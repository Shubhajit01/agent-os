import asyncio
import copy
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field, replace
from typing import Literal

from agent_os_trial.domain import (
    AgentMessage,
    AgentUpdate,
    Change,
    ProjectId,
    Requirement,
    RequirementId,
    RequirementLockedChange,
    RequirementReplacedChange,
    Task,
    TaskDiscardedChange,
    TaskId,
    TaskStartedChange,
    TurnEnded,
)
from agent_os_trial.errors import AgentProtocolError, ChangeError, ClaimLost, RequirementNotFound
from agent_os_trial.services import AgentSession, StateAccess, Workspace


@dataclass
class Rows:
    requirements: dict[RequirementId, Requirement]
    tasks: dict[TaskId, Task]
    claimed: set[TaskId]


def apply_to(rows: Rows, change: Change) -> None:
    match change:
        case RequirementLockedChange(requirement):
            _set_requirement(rows, requirement, "locked")
        case RequirementReplacedChange(requirement, _):
            _set_requirement(rows, requirement, "replaced")
        case TaskDiscardedChange(task):
            _set_task(rows, task, "discarded")
            rows.claimed.discard(task)
        case TaskStartedChange(task, _):
            _set_task(rows, task, "running")


def _set_requirement(rows: Rows, id: RequirementId, status: Literal["locked", "replaced"]) -> None:
    if id not in rows.requirements:
        raise ChangeError(f"no {id}")
    rows.requirements[id] = replace(rows.requirements[id], status=status)


def _set_task(rows: Rows, id: TaskId, status: Literal["discarded", "running"]) -> None:
    if id not in rows.tasks:
        raise ChangeError(f"no {id}")
    rows.tasks[id] = replace(rows.tasks[id], status=status)


@dataclass
class RowsAccess:
    store: "InMemoryStateStore"
    rows: Rows

    async def apply(self, project: ProjectId, change: Change) -> None:
        apply_to(self.rows, change)
        self.store.applied.append(change)

    async def requirement(self, project: ProjectId, id: RequirementId) -> Requirement:
        if id not in self.rows.requirements:
            raise RequirementNotFound(id)
        return self.rows.requirements[id]

    async def tasks_of(self, project: ProjectId, requirement: RequirementId) -> list[Task]:
        return [task for task in self.rows.tasks.values() if task.requirement_id == requirement]


class InMemoryStateStore:
    """A transaction works on a copy of the rows and keeps it only when the block ends with no
    exception. One transaction at a time, like SQLite."""

    def __init__(self, requirements: list[Requirement], tasks: list[Task]) -> None:
        self.rows = Rows(
            {row.id: row for row in requirements},
            {row.id: row for row in tasks},
            {task.id for task in tasks if task.status == "claimed"},
        )
        self.applied: list[Change] = []
        self._one_transaction_at_a_time = asyncio.Lock()

    async def apply(self, project: ProjectId, change: Change) -> None:
        await RowsAccess(self, self.rows).apply(project, change)

    async def requirement(self, project: ProjectId, id: RequirementId) -> Requirement:
        return await RowsAccess(self, self.rows).requirement(project, id)

    async def tasks_of(self, project: ProjectId, requirement: RequirementId) -> list[Task]:
        return await RowsAccess(self, self.rows).tasks_of(project, requirement)

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[StateAccess]:
        async with self._one_transaction_at_a_time:
            working = copy.deepcopy(self.rows)
            applied_before = len(self.applied)
            try:
                yield RowsAccess(self, working)
            except BaseException:
                del self.applied[applied_before:]
                raise
            self.rows = working

    async def heartbeat(self, project: ProjectId, task: TaskId) -> None:
        if task not in self.rows.claimed:
            raise ClaimLost(task)

    def discard_task(self, task: TaskId) -> None:
        apply_to(self.rows, TaskDiscardedChange(task))


class InstantClock:
    async def sleep(self, seconds: float) -> None:
        await asyncio.sleep(0.001)


AgentBehaviour = Literal["answers", "works-until-stopped", "breaks"]


@dataclass
class FakeAgentRuntime:
    behaviour: AgentBehaviour
    result: str = ""
    opened: int = 0
    closed: int = 0

    @asynccontextmanager
    async def open(
        self, cwd: str, access: Literal["read-only", "workspace-write"]
    ) -> AsyncIterator[AgentSession]:
        self.opened += 1
        try:
            yield FakeSession(self)
        finally:
            self.closed += 1


@dataclass
class FakeSession:
    runtime: FakeAgentRuntime

    async def prompt(self, text: str) -> AsyncIterator[AgentUpdate]:
        yield AgentMessage("working")
        if self.runtime.behaviour == "breaks":
            raise AgentProtocolError("the agent process died")
        if self.runtime.behaviour == "answers":
            yield TurnEnded("end_turn", self.runtime.result)
            return
        while True:
            await asyncio.sleep(0.001)
            yield AgentMessage("still working")


@dataclass
class FakeWorkspaces:
    removed: list[str] = field(default_factory=list)

    async def prepare(self, project: ProjectId, task: Task) -> Workspace:
        return Workspace(f"/tmp/work/{task.id}", f"agent-os/{task.id}")

    async def remove(self, project: ProjectId, workspace: Workspace) -> None:
        self.removed.append(workspace.path)


@dataclass
class FakeRunLog:
    lines: list[AgentUpdate] = field(default_factory=list)
    finished: list[TaskId] = field(default_factory=list)

    async def write(
        self, project: ProjectId, task: TaskId, attempt: int, update: AgentUpdate
    ) -> None:
        self.lines.append(update)

    async def finish(self, project: ProjectId, task: TaskId, attempt: int) -> None:
        self.finished.append(task)
