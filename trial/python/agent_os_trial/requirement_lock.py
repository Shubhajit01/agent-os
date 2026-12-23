from dataclasses import dataclass

from .domain import ProjectId, Requirement, RequirementId, RequirementLockedChange
from .errors import NotStructured, RequirementLocked, RequirementNotFound
from .services import ChangeManager, ProjectStateStore


@dataclass(frozen=True)
class RequirementLock:
    """`agent-os req lock`. Same work as RequirementRefinementLive.lock."""

    state: ProjectStateStore
    changes: ChangeManager

    async def lock(self, project: ProjectId, id: RequirementId) -> Requirement:
        """Locks a structured draft. When it replaces an older requirement, the old work is
        discarded in the same transaction.

        Raises RequirementNotFound, RequirementLocked, NotStructured,
        RequirementCannotBeReplaced, ChangeError.
        """
        draft = await self._find_draft(project, id)
        if draft.structured is None:
            raise NotStructured(id)
        async with self.state.transaction() as transaction:
            await transaction.apply(project, RequirementLockedChange(id))
            await self.changes.discard_work_of_replaced_requirement(transaction, project, draft)
        return await self._read_locked_requirement(project, id)

    async def _find_draft(self, project: ProjectId, id: RequirementId) -> Requirement:
        requirement = await self.state.requirement(project, id)
        if requirement.status != "draft":
            raise RequirementLocked(id)
        return requirement

    async def _read_locked_requirement(self, project: ProjectId, id: RequirementId) -> Requirement:
        try:
            return await self.state.requirement(project, id)
        except RequirementNotFound as missing:
            raise AssertionError(f"requirement {id} was just locked but is not there") from missing
