"""A small copy of the domain types that the trial needs."""

from dataclasses import dataclass
from typing import Literal, NewType

ProjectId = NewType("ProjectId", str)
RequirementId = NewType("RequirementId", str)
TaskId = NewType("TaskId", str)

RequirementStatus = Literal["draft", "locked", "planned", "done", "replaced", "cancelled"]
TaskStatus = Literal[
    "planned", "claimed", "running", "verified", "in_review", "done", "failed", "discarded"
]


@dataclass(frozen=True)
class StructuredRequirement:
    goal: str


@dataclass(frozen=True)
class Requirement:
    id: RequirementId
    status: RequirementStatus
    text: str
    structured: StructuredRequirement | None = None
    replaces: RequirementId | None = None


@dataclass(frozen=True)
class Task:
    id: TaskId
    requirement_id: RequirementId
    status: TaskStatus
    attempts: int
    title: str


@dataclass(frozen=True)
class RequirementLockedChange:
    requirement: RequirementId


@dataclass(frozen=True)
class RequirementReplacedChange:
    requirement: RequirementId
    by: RequirementId


@dataclass(frozen=True)
class TaskDiscardedChange:
    task: TaskId


@dataclass(frozen=True)
class TaskStartedChange:
    task: TaskId
    attempt: int


Change = (
    RequirementLockedChange | RequirementReplacedChange | TaskDiscardedChange | TaskStartedChange
)


@dataclass(frozen=True)
class AgentMessage:
    text: str


@dataclass(frozen=True)
class TurnEnded:
    stop_reason: str
    result: str | None = None


AgentUpdate = AgentMessage | TurnEnded


@dataclass(frozen=True)
class RunOutcome:
    """The agent's final answer of one attempt (a part of the real one)."""

    outcome: Literal["changed", "no-change", "failed"]
    summary: str


UNFINISHED_TASK_STATUSES: frozenset[TaskStatus] = frozenset(
    {"planned", "claimed", "running", "verified", "in_review"}
)
REPLACEABLE_REQUIREMENT_STATUSES: frozenset[RequirementStatus] = frozenset({"locked", "planned"})
