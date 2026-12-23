import asyncio

import pytest

from agent_os_trial.change_manager import ChangeManagerOnState
from agent_os_trial.domain import (
    ProjectId,
    Requirement,
    RequirementId,
    RequirementStatus,
    StructuredRequirement,
    Task,
    TaskId,
    TaskStatus,
)
from agent_os_trial.errors import NotStructured, RequirementCannotBeReplaced, RequirementLocked
from agent_os_trial.requirement_lock import RequirementLock

from .fakes import InMemoryStateStore

PROJECT = ProjectId("project-1")
OLD = RequirementId("requirement-old")
NEW = RequirementId("requirement-new")


def old_requirement(status: RequirementStatus) -> Requirement:
    return Requirement(OLD, status, "old")


def change_of_old(status: RequirementStatus) -> Requirement:
    return Requirement(NEW, status, "new", StructuredRequirement("g"), replaces=OLD)


def task_of_old(id: str, status: TaskStatus) -> Task:
    return Task(TaskId(id), OLD, status, 1, id)


def set_up(
    requirements: list[Requirement], tasks: list[Task] | None = None
) -> tuple[RequirementLock, InMemoryStateStore]:
    store = InMemoryStateStore(requirements, tasks or [])
    return RequirementLock(store, ChangeManagerOnState()), store


def test_locks_a_structured_draft() -> None:
    draft = Requirement(NEW, "draft", "t", StructuredRequirement("g"))
    lock, _ = set_up([draft])
    assert asyncio.run(lock.lock(PROJECT, NEW)).status == "locked"


def test_a_draft_with_no_structured_form_is_not_structured() -> None:
    lock, _ = set_up([Requirement(NEW, "draft", "t")])
    with pytest.raises(NotStructured):
        asyncio.run(lock.lock(PROJECT, NEW))


def test_a_locked_requirement_is_requirement_locked() -> None:
    lock, _ = set_up([change_of_old("locked"), old_requirement("planned")])
    with pytest.raises(RequirementLocked):
        asyncio.run(lock.lock(PROJECT, NEW))


def test_locking_a_change_discards_the_unfinished_work_of_the_old_requirement() -> None:
    lock, store = set_up(
        [change_of_old("draft"), old_requirement("planned")],
        [task_of_old("task-running", "running"), task_of_old("task-done", "done")],
    )
    asyncio.run(lock.lock(PROJECT, NEW))
    assert store.rows.requirements[OLD].status == "replaced"
    assert store.rows.tasks[TaskId("task-running")].status == "discarded"
    assert store.rows.tasks[TaskId("task-done")].status == "done"


def test_when_the_old_requirement_cannot_be_replaced_nothing_is_locked() -> None:
    lock, store = set_up([change_of_old("draft"), old_requirement("done")])
    with pytest.raises(RequirementCannotBeReplaced):
        asyncio.run(lock.lock(PROJECT, NEW))
    assert store.rows.requirements[NEW].status == "draft"
    assert store.applied == []
