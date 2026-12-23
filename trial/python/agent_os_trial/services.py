"""The services, as Protocols. A class that has the methods fits; no base class is needed."""

from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from typing import Literal, Protocol

from .domain import AgentUpdate, Change, ProjectId, Requirement, RequirementId, Task, TaskId


class StateAccess(Protocol):
    """The reads and writes that both the store and an open transaction have."""

    async def apply(self, project: ProjectId, change: Change) -> None:
        """Raises ChangeError."""
        ...

    async def requirement(self, project: ProjectId, id: RequirementId) -> Requirement:
        """Raises RequirementNotFound."""
        ...

    async def tasks_of(self, project: ProjectId, requirement: RequirementId) -> list[Task]: ...


class ProjectStateStore(StateAccess, Protocol):
    def transaction(self) -> AbstractAsyncContextManager[StateAccess]:
        """`async with store.transaction() as transaction:` An exception in the block rolls back
        all of it. The block must use `transaction`, not the store: the store waits for the
        transaction to end, so a call to it inside would wait forever."""
        ...

    async def heartbeat(self, project: ProjectId, task: TaskId) -> None:
        """Raises ClaimLost when this device no longer holds the claim."""
        ...


class ChangeManager(Protocol):
    async def discard_work_of_replaced_requirement(
        self, transaction: StateAccess, project: ProjectId, replacement: Requirement
    ) -> list[TaskId]:
        """Inside the lock's transaction. Raises RequirementCannotBeReplaced, ChangeError."""
        ...


@dataclass(frozen=True)
class Workspace:
    path: str
    branch: str


class Workspaces(Protocol):
    async def prepare(self, project: ProjectId, task: Task) -> Workspace:
        """Raises WorkspaceError."""
        ...

    async def remove(self, project: ProjectId, workspace: Workspace) -> None:
        """Raises WorkspaceError."""
        ...


class AgentSession(Protocol):
    def prompt(self, text: str) -> AsyncIterator[AgentUpdate]:
        """One turn. Ends with TurnEnded. A cancel of the task cancels the turn. Raises
        AgentProtocolError."""
        ...


class AgentRuntime(Protocol):
    def open(
        self, cwd: str, access: Literal["read-only", "workspace-write"]
    ) -> AbstractAsyncContextManager[AgentSession]:
        """`async with runtime.open(...) as session:` The agent stops when the block ends.
        Raises AgentStartError."""
        ...


class RunLog(Protocol):
    async def write(
        self, project: ProjectId, task: TaskId, attempt: int, update: AgentUpdate
    ) -> None: ...

    async def finish(self, project: ProjectId, task: TaskId, attempt: int) -> None: ...


class Clock(Protocol):
    """Time, given as a service so that tests do not wait."""

    async def sleep(self, seconds: float) -> None: ...
