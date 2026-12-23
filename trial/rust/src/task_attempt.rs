use crate::domain::{AgentUpdate, Change, ProjectId, RunOutcome, Task};
use crate::errors::{AgentProtocolError, AttemptError, ClaimLost};
use crate::services::{
    Access, AgentRuntime, AgentSession, Clock, ProjectStateStore, RunLog, Workspace, Workspaces,
};
use std::time::Duration;
use tokio_util::sync::CancellationToken;

const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(10);

/// One attempt of a claimed task. Same work as `runAgentTurn` and `run` in `TaskRunnerLive`,
/// without the checks after the turn.
pub struct TaskAttemptRunner<W, R, L, S, C> {
    pub workspaces: W,
    pub runtime: R,
    pub run_log: L,
    pub state: S,
    pub clock: C,
}

impl<W, R, L, S, C> TaskAttemptRunner<W, R, L, S, C>
where
    W: Workspaces,
    R: AgentRuntime,
    L: RunLog,
    S: ProjectStateStore,
    C: Clock,
{
    /// Runs one turn of the agent in a new work tree, raced with the heartbeat. A lost claim
    /// (for example a discard) stops the turn with `ClaimLost`; `stop` (pause, daemon stop)
    /// with `Stopped`. The agent is stopped, the run log finished and the work tree removed,
    /// whatever the end. The caller must not drop this future before it ends: the cleanup is
    /// async, and Rust runs no async code on drop.
    pub async fn run(
        &self,
        project: &ProjectId,
        task: &Task,
        stop: &CancellationToken,
    ) -> Result<RunOutcome, AttemptError> {
        let workspace = self.workspaces.prepare(project, task).await?;
        let outcome = self.run_agent_turn(project, task, &workspace, stop).await;
        self.finish_run_log_and_remove_workspace(project, task, &workspace)
            .await;
        outcome
    }

    async fn run_agent_turn(
        &self,
        project: &ProjectId,
        task: &Task,
        workspace: &Workspace,
        stop: &CancellationToken,
    ) -> Result<RunOutcome, AttemptError> {
        let mut session = self
            .runtime
            .open(&workspace.path, Access::WorkspaceWrite)
            .await?;
        let updates = self
            .start_and_race_turn_with_heartbeat(project, task, &mut session, stop)
            .await;
        session.close().await;
        Ok(read_run_outcome(&updates?)?)
    }

    async fn start_and_race_turn_with_heartbeat(
        &self,
        project: &ProjectId,
        task: &Task,
        session: &mut R::Session,
        stop: &CancellationToken,
    ) -> Result<Vec<AgentUpdate>, AttemptError> {
        let started = Change::TaskStarted {
            task: task.id.clone(),
            attempt: task.attempts,
        };
        self.state.apply(project, started).await?;
        // `select!` drops the two that lose, and dropping a future stops it.
        tokio::select! {
            updates = self.collect_updates(project, task, session) => Ok(updates?),
            lost = self.keep_claim_alive(project, task) => Err(lost.into()),
            () = stop.cancelled() => Err(AttemptError::Stopped),
        }
    }

    /// Renews the claim until it is gone; then gives `ClaimLost`.
    async fn keep_claim_alive(&self, project: &ProjectId, task: &Task) -> ClaimLost {
        loop {
            if let Err(lost) = self.state.heartbeat(project, &task.id).await {
                return lost;
            }
            self.clock.sleep(HEARTBEAT_INTERVAL).await;
        }
    }

    async fn collect_updates(
        &self,
        project: &ProjectId,
        task: &Task,
        session: &mut R::Session,
    ) -> Result<Vec<AgentUpdate>, AgentProtocolError> {
        let mut stream = session.prompt(&format!("Do the task: {}", task.title));
        let mut updates = Vec::new();
        while let Some(update) = stream.recv().await {
            let update = update?;
            self.run_log
                .write(project, &task.id, task.attempts, &update)
                .await;
            updates.push(update);
        }
        Ok(updates)
    }

    async fn finish_run_log_and_remove_workspace(
        &self,
        project: &ProjectId,
        task: &Task,
        workspace: &Workspace,
    ) {
        self.run_log.finish(project, &task.id, task.attempts).await;
        if let Err(error) = self.workspaces.remove(project, workspace).await {
            eprintln!("work tree not removed: {error}");
        }
    }
}

fn read_run_outcome(updates: &[AgentUpdate]) -> Result<RunOutcome, AgentProtocolError> {
    let turn_end = updates.iter().rev().find_map(|update| match update {
        AgentUpdate::TurnEnded {
            stop_reason,
            result,
        } => Some((stop_reason.as_str(), result)),
        AgentUpdate::Message { .. } => None,
    });
    let Some(("end_turn", result)) = turn_end else {
        return Err(AgentProtocolError("the turn did not end".into()));
    };
    serde_json::from_str(result.as_deref().unwrap_or(""))
        .map_err(|_| AgentProtocolError("the answer is not a run outcome".into()))
}

#[cfg(test)]
mod tests {
    use super::TaskAttemptRunner;
    use crate::domain::{ProjectId, RequirementId, RunOutcome, Task, TaskId, TaskStatus};
    use crate::errors::{AttemptError, ClaimLost};
    use crate::fakes::{
        AgentBehaviour, FakeAgentRuntime, FakeRunLog, FakeWorkspaces, InMemoryStateStore,
        InstantClock,
    };
    use std::time::Duration;
    use tokio_util::sync::CancellationToken;

    type Runner = TaskAttemptRunner<
        FakeWorkspaces,
        FakeAgentRuntime,
        FakeRunLog,
        InMemoryStateStore,
        InstantClock,
    >;

    fn project() -> ProjectId {
        ProjectId("project-1".into())
    }
    fn task() -> Task {
        Task {
            id: TaskId("task-1".into()),
            requirement_id: RequirementId("requirement-1".into()),
            status: TaskStatus::Claimed,
            attempts: 1,
            title: "add a button".into(),
        }
    }
    fn set_up(behaviour: AgentBehaviour) -> Runner {
        TaskAttemptRunner {
            workspaces: FakeWorkspaces::default(),
            runtime: FakeAgentRuntime {
                behaviour,
                sessions: Default::default(),
            },
            run_log: FakeRunLog::default(),
            state: InMemoryStateStore::new(vec![], vec![task()]),
            clock: InstantClock,
        }
    }
    /// The agent is stopped, the run log finished, the work tree removed.
    fn expect_everything_cleaned_up(runner: &Runner) {
        assert_eq!(*runner.runtime.sessions.lock().unwrap(), (1, 1));
        assert_eq!(*runner.run_log.finished.lock().unwrap(), vec![task().id]);
        assert_eq!(
            *runner.workspaces.removed.lock().unwrap(),
            vec!["/tmp/work/task-1".to_string()]
        );
    }

    #[tokio::test]
    async fn gives_the_agents_answer_and_cleans_up() {
        let runner = set_up(AgentBehaviour::Answers(
            r#"{"outcome":"changed","summary":"done"}"#,
        ));
        let outcome = runner
            .run(&project(), &task(), &CancellationToken::new())
            .await;
        let expected = RunOutcome {
            outcome: "changed".into(),
            summary: "done".into(),
        };
        assert_eq!(outcome, Ok(expected));
        expect_everything_cleaned_up(&runner);
    }

    #[tokio::test]
    async fn a_discard_during_the_turn_stops_the_agent_with_claim_lost() {
        let runner = set_up(AgentBehaviour::WorksUntilStopped);
        let store = runner.state.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(20)).await;
            store.discard_task(&task().id);
        });
        let outcome = runner
            .run(&project(), &task(), &CancellationToken::new())
            .await;
        assert_eq!(outcome, Err(AttemptError::ClaimLost(ClaimLost(task().id))));
        expect_everything_cleaned_up(&runner);
    }

    #[tokio::test]
    async fn a_pause_stops_the_agent_and_cleans_up() {
        let runner = set_up(AgentBehaviour::WorksUntilStopped);
        let stop = CancellationToken::new();
        let pause = stop.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(20)).await;
            pause.cancel();
        });
        let outcome = runner.run(&project(), &task(), &stop).await;
        assert_eq!(outcome, Err(AttemptError::Stopped));
        expect_everything_cleaned_up(&runner);
    }

    #[tokio::test]
    async fn a_broken_agent_stream_is_an_agent_protocol_error() {
        let runner = set_up(AgentBehaviour::Breaks);
        let outcome = runner
            .run(&project(), &task(), &CancellationToken::new())
            .await;
        assert!(matches!(outcome, Err(AttemptError::AgentProtocol(_))));
        expect_everything_cleaned_up(&runner);
    }
}
