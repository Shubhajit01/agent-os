from .domain import (
    REPLACEABLE_REQUIREMENT_STATUSES,
    UNFINISHED_TASK_STATUSES,
    ProjectId,
    Requirement,
    RequirementReplacedChange,
    TaskDiscardedChange,
    TaskId,
)
from .errors import RequirementCannotBeReplaced, RequirementNotFound
from .services import StateAccess


class ChangeManagerOnState:
    """The part of ChangeManagerLive that req lock calls."""

    async def discard_work_of_replaced_requirement(
        self, transaction: StateAccess, project: ProjectId, replacement: Requirement
    ) -> list[TaskId]:
        if replacement.replaces is None:
            return []
        try:
            old = await transaction.requirement(project, replacement.replaces)
        except RequirementNotFound as missing:
            raise AssertionError(
                f"replaced requirement {replacement.replaces} is not there"
            ) from missing
        if old.status not in REPLACEABLE_REQUIREMENT_STATUSES:
            raise RequirementCannotBeReplaced(old.id)
        discarded = await self._discard_unfinished_tasks(transaction, project, old)
        await transaction.apply(project, RequirementReplacedChange(old.id, by=replacement.id))
        return discarded

    async def _discard_unfinished_tasks(
        self, transaction: StateAccess, project: ProjectId, old: Requirement
    ) -> list[TaskId]:
        discarded: list[TaskId] = []
        for task in await transaction.tasks_of(project, old.id):
            if task.status in UNFINISHED_TASK_STATUSES:
                await transaction.apply(project, TaskDiscardedChange(task.id))
                discarded.append(task.id)
        return discarded
