import asyncio
import json
import logging
from dataclasses import dataclass

from .domain import AgentUpdate, ProjectId, RunOutcome, Task, TaskStartedChange, TurnEnded
from .errors import AgentProtocolError, ClaimLost, WorkspaceError
from .services import (
    AgentRuntime,
    AgentSession,
    Clock,
    ProjectStateStore,
    RunLog,
    Workspace,
    Workspaces,
)

HEARTBEAT_SECONDS = 10.0


@dataclass(frozen=True)
class TaskAttemptRunner:
    """One attempt of a claimed task. Same work as runAgentTurn and run in TaskRunnerLive,
    without the checks after the turn."""

    workspaces: Workspaces
    runtime: AgentRuntime
    run_log: RunLog
    state: ProjectStateStore
    clock: Clock
    logger: logging.Logger

    async def run(self, project: ProjectId, task: Task) -> RunOutcome:
        """Runs one turn of the agent in a new work tree, raced with the heartbeat. A lost claim
        (for example a discard) stops the turn with ClaimLost. A pause or a daemon stop cancels
        the asyncio task that runs this. The agent is stopped, the run log finished and the work
        tree removed, whatever the end.

        Raises WorkspaceError, AgentStartError, AgentProtocolError, ClaimLost, ChangeError,
        asyncio.CancelledError.
        """
        workspace = await self.workspaces.prepare(project, task)
        try:
            return await self._run_agent_turn(project, task, workspace)
        finally:
            await self._finish_run_log_and_remove_workspace(project, task, workspace)

    async def _run_agent_turn(
        self, project: ProjectId, task: Task, workspace: Workspace
    ) -> RunOutcome:
        async with self.runtime.open(workspace.path, "workspace-write") as session:
            await self.state.apply(project, TaskStartedChange(task.id, task.attempts))
            updates = await self._race_turn_with_heartbeat(project, task, session)
        return read_run_outcome(updates)

    async def _race_turn_with_heartbeat(
        self, project: ProjectId, task: Task, session: AgentSession
    ) -> list[AgentUpdate]:
        """The TaskGroup cancels the turn when the heartbeat raises, and waits for both. It wraps
        an error in an ExceptionGroup, so the known ones are taken out again."""
        try:
            async with asyncio.TaskGroup() as group:
                heartbeat = group.create_task(self._keep_claim_alive(project, task))
                updates = await self._collect_updates(project, task, session)
                heartbeat.cancel()
            return updates
        except* ClaimLost as lost:
            raise lost.exceptions[0] from None
        except* AgentProtocolError as broken:
            raise broken.exceptions[0] from None

    async def _keep_claim_alive(self, project: ProjectId, task: Task) -> None:
        """Renews the claim until cancelled. Raises ClaimLost when the claim is gone."""
        while True:
            await self.state.heartbeat(project, task.id)
            await self.clock.sleep(HEARTBEAT_SECONDS)

    async def _collect_updates(
        self, project: ProjectId, task: Task, session: AgentSession
    ) -> list[AgentUpdate]:
        updates: list[AgentUpdate] = []
        async for update in session.prompt(f"Do the task: {task.title}"):
            await self.run_log.write(project, task.id, task.attempts, update)
            updates.append(update)
        return updates

    async def _finish_run_log_and_remove_workspace(
        self, project: ProjectId, task: Task, workspace: Workspace
    ) -> None:
        await self.run_log.finish(project, task.id, task.attempts)
        try:
            await self.workspaces.remove(project, workspace)
        except WorkspaceError as error:
            self.logger.warning("work tree not removed: %s", error)


def read_run_outcome(updates: list[AgentUpdate]) -> RunOutcome:
    turn_ends = [update for update in updates if isinstance(update, TurnEnded)]
    if not turn_ends or turn_ends[-1].stop_reason != "end_turn":
        raise AgentProtocolError("the turn did not end")
    try:
        answer = json.loads(turn_ends[-1].result or "")
        return RunOutcome(outcome=answer["outcome"], summary=answer["summary"])
    except (ValueError, KeyError, TypeError) as error:
        raise AgentProtocolError("the answer is not a run outcome") from error
