use crate::domain::{
    AgentUpdate, Change, ProjectId, Requirement, RequirementId, RequirementStatus, Task, TaskId,
    TaskStatus,
};
use crate::errors::{
    AgentProtocolError, AgentStartError, ChangeError, ClaimLost, RequirementNotFound,
    WorkspaceError,
};
use crate::services::{
    Access, AgentRuntime, AgentSession, Clock, ProjectStateStore, RunLog, StateAccess, Transaction,
    Workspace, Workspaces,
};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{OwnedMutexGuard, mpsc};

#[derive(Clone, Debug, Default)]
pub struct Rows {
    pub requirements: HashMap<RequirementId, Requirement>,
    pub tasks: HashMap<TaskId, Task>,
    pub claimed: HashSet<TaskId>,
}

impl Rows {
    fn apply(&mut self, change: &Change) -> Result<(), ChangeError> {
        match change {
            Change::RequirementLocked { requirement } => {
                self.set_requirement(requirement, RequirementStatus::Locked)
            }
            Change::RequirementReplaced { requirement, .. } => {
                self.set_requirement(requirement, RequirementStatus::Replaced)
            }
            Change::TaskDiscarded { task } => {
                self.claimed.remove(task);
                self.set_task(task, TaskStatus::Discarded)
            }
            Change::TaskStarted { task, .. } => self.set_task(task, TaskStatus::Running),
        }
    }

    fn set_requirement(
        &mut self,
        id: &RequirementId,
        status: RequirementStatus,
    ) -> Result<(), ChangeError> {
        let row = self
            .requirements
            .get_mut(id)
            .ok_or_else(|| ChangeError(format!("no {id}")))?;
        row.status = status;
        Ok(())
    }

    fn set_task(&mut self, id: &TaskId, status: TaskStatus) -> Result<(), ChangeError> {
        let row = self
            .tasks
            .get_mut(id)
            .ok_or_else(|| ChangeError(format!("no {id}")))?;
        row.status = status;
        Ok(())
    }
}

#[derive(Default)]
struct Shared {
    rows: Mutex<Rows>,
    applied: Mutex<Vec<Change>>,
    one_transaction_at_a_time: Arc<tokio::sync::Mutex<()>>,
}

/// A transaction works on a copy of the rows and keeps it only on `commit`.
#[derive(Clone, Default)]
pub struct InMemoryStateStore {
    shared: Arc<Shared>,
}

impl InMemoryStateStore {
    pub fn new(requirements: Vec<Requirement>, tasks: Vec<Task>) -> Self {
        let store = Self::default();
        {
            let mut rows = store.shared.rows.lock().unwrap();
            for task in &tasks {
                if task.status == TaskStatus::Claimed {
                    rows.claimed.insert(task.id.clone());
                }
            }
            rows.requirements = requirements
                .into_iter()
                .map(|row| (row.id.clone(), row))
                .collect();
            rows.tasks = tasks.into_iter().map(|row| (row.id.clone(), row)).collect();
        }
        store
    }

    pub fn rows(&self) -> Rows {
        self.shared.rows.lock().unwrap().clone()
    }

    pub fn applied(&self) -> Vec<Change> {
        self.shared.applied.lock().unwrap().clone()
    }

    pub fn discard_task(&self, task: &TaskId) {
        let change = Change::TaskDiscarded { task: task.clone() };
        self.shared.rows.lock().unwrap().apply(&change).unwrap();
    }
}

fn read_requirement(rows: &Rows, id: &RequirementId) -> Result<Requirement, RequirementNotFound> {
    rows.requirements
        .get(id)
        .cloned()
        .ok_or_else(|| RequirementNotFound(id.clone()))
}

fn read_tasks_of(rows: &Rows, requirement: &RequirementId) -> Vec<Task> {
    rows.tasks
        .values()
        .filter(|task| &task.requirement_id == requirement)
        .cloned()
        .collect()
}

impl StateAccess for InMemoryStateStore {
    async fn apply(&self, _project: &ProjectId, change: Change) -> Result<(), ChangeError> {
        self.shared.rows.lock().unwrap().apply(&change)?;
        self.shared.applied.lock().unwrap().push(change);
        Ok(())
    }
    async fn requirement(
        &self,
        _project: &ProjectId,
        id: &RequirementId,
    ) -> Result<Requirement, RequirementNotFound> {
        read_requirement(&self.shared.rows.lock().unwrap(), id)
    }
    async fn tasks_of(&self, _project: &ProjectId, requirement: &RequirementId) -> Vec<Task> {
        read_tasks_of(&self.shared.rows.lock().unwrap(), requirement)
    }
}

pub struct InMemoryTransaction {
    shared: Arc<Shared>,
    working: Mutex<Rows>,
    changes: Mutex<Vec<Change>>,
    _one_at_a_time: OwnedMutexGuard<()>,
}

impl StateAccess for InMemoryTransaction {
    async fn apply(&self, _project: &ProjectId, change: Change) -> Result<(), ChangeError> {
        self.working.lock().unwrap().apply(&change)?;
        self.changes.lock().unwrap().push(change);
        Ok(())
    }
    async fn requirement(
        &self,
        _project: &ProjectId,
        id: &RequirementId,
    ) -> Result<Requirement, RequirementNotFound> {
        read_requirement(&self.working.lock().unwrap(), id)
    }
    async fn tasks_of(&self, _project: &ProjectId, requirement: &RequirementId) -> Vec<Task> {
        read_tasks_of(&self.working.lock().unwrap(), requirement)
    }
}

impl Transaction for InMemoryTransaction {
    async fn commit(self) -> Result<(), ChangeError> {
        *self.shared.rows.lock().unwrap() = self.working.into_inner().unwrap();
        self.shared
            .applied
            .lock()
            .unwrap()
            .extend(self.changes.into_inner().unwrap());
        Ok(())
    }
}

impl ProjectStateStore for InMemoryStateStore {
    type Transaction = InMemoryTransaction;

    async fn begin(&self) -> InMemoryTransaction {
        let guard = self
            .shared
            .one_transaction_at_a_time
            .clone()
            .lock_owned()
            .await;
        InMemoryTransaction {
            shared: self.shared.clone(),
            working: Mutex::new(self.rows()),
            changes: Mutex::new(Vec::new()),
            _one_at_a_time: guard,
        }
    }

    async fn heartbeat(&self, _project: &ProjectId, task: &TaskId) -> Result<(), ClaimLost> {
        if self.shared.rows.lock().unwrap().claimed.contains(task) {
            Ok(())
        } else {
            Err(ClaimLost(task.clone()))
        }
    }
}

pub struct InstantClock;

impl Clock for InstantClock {
    async fn sleep(&self, _duration: Duration) {
        tokio::time::sleep(Duration::from_millis(1)).await;
    }
}

#[derive(Clone, Copy)]
pub enum AgentBehaviour {
    Answers(&'static str),
    WorksUntilStopped,
    Breaks,
}

#[derive(Clone)]
pub struct FakeAgentRuntime {
    pub behaviour: AgentBehaviour,
    pub sessions: Arc<Mutex<(u32, u32)>>,
}

pub struct FakeSession {
    behaviour: AgentBehaviour,
    sessions: Arc<Mutex<(u32, u32)>>,
}

impl AgentRuntime for FakeAgentRuntime {
    type Session = FakeSession;
    async fn open(&self, _cwd: &str, _access: Access) -> Result<FakeSession, AgentStartError> {
        self.sessions.lock().unwrap().0 += 1;
        Ok(FakeSession {
            behaviour: self.behaviour,
            sessions: self.sessions.clone(),
        })
    }
}

impl AgentSession for FakeSession {
    fn prompt(&mut self, _text: &str) -> mpsc::Receiver<Result<AgentUpdate, AgentProtocolError>> {
        let (sender, receiver) = mpsc::channel(1);
        let behaviour = self.behaviour;
        tokio::spawn(async move {
            let message = |text: &str| Ok(AgentUpdate::Message { text: text.into() });
            if sender.send(message("working")).await.is_err() {
                return;
            }
            match behaviour {
                AgentBehaviour::Breaks => {
                    let _ = sender
                        .send(Err(AgentProtocolError("the agent process died".into())))
                        .await;
                }
                AgentBehaviour::Answers(result) => {
                    let end = AgentUpdate::TurnEnded {
                        stop_reason: "end_turn".into(),
                        result: Some(result.into()),
                    };
                    let _ = sender.send(Ok(end)).await;
                }
                AgentBehaviour::WorksUntilStopped => {
                    while sender.send(message("still working")).await.is_ok() {
                        tokio::time::sleep(Duration::from_millis(1)).await;
                    }
                }
            }
        });
        receiver
    }

    async fn close(self) {
        self.sessions.lock().unwrap().1 += 1;
    }
}

#[derive(Clone, Default)]
pub struct FakeWorkspaces {
    pub removed: Arc<Mutex<Vec<String>>>,
}

impl Workspaces for FakeWorkspaces {
    async fn prepare(
        &self,
        _project: &ProjectId,
        task: &Task,
    ) -> Result<Workspace, WorkspaceError> {
        Ok(Workspace {
            path: format!("/tmp/work/{}", task.id),
            branch: format!("agent-os/{}", task.id),
        })
    }
    async fn remove(
        &self,
        _project: &ProjectId,
        workspace: &Workspace,
    ) -> Result<(), WorkspaceError> {
        self.removed.lock().unwrap().push(workspace.path.clone());
        Ok(())
    }
}

#[derive(Clone, Default)]
pub struct FakeRunLog {
    pub lines: Arc<Mutex<Vec<AgentUpdate>>>,
    pub finished: Arc<Mutex<Vec<TaskId>>>,
}

impl RunLog for FakeRunLog {
    async fn write(
        &self,
        _project: &ProjectId,
        _task: &TaskId,
        _attempt: u32,
        update: &AgentUpdate,
    ) {
        self.lines.lock().unwrap().push(update.clone());
    }
    async fn finish(&self, _project: &ProjectId, task: &TaskId, _attempt: u32) {
        self.finished.lock().unwrap().push(task.clone());
    }
}
