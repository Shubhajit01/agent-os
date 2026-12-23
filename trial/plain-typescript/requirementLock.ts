import type { ProjectId, Requirement, RequirementId } from "./domain.ts"
import type {
  ChangeError,
  NotStructured,
  RequirementCannotBeReplaced,
  RequirementLocked,
  RequirementNotFound,
} from "./errors.ts"
import { failure, type Result, success } from "./result.ts"
import type { ChangeManager, ProjectStateStore } from "./services.ts"

export type LockError =
  | RequirementNotFound
  | RequirementLocked
  | NotStructured
  | RequirementCannotBeReplaced
  | ChangeError

/**
 * `agent-os req lock`, in plain TypeScript. The same work as `RequirementRefinementLive.lock`:
 * the requirement must be a draft with a structured form; then, in one transaction,
 * `requirement.locked` and the discard of the work of the requirement it replaces.
 */
export const makeRequirementLock = (dependencies: {
  readonly state: ProjectStateStore
  readonly changes: ChangeManager
}) => {
  const { state, changes } = dependencies

  const findDraft = async (
    project: ProjectId,
    id: RequirementId,
  ): Promise<Result<Requirement, RequirementNotFound | RequirementLocked>> => {
    const found = await state.requirement(project, id)
    if (!found.ok) return found
    if (found.value.status !== "draft") {
      return failure({ kind: "RequirementLocked", requirement: id })
    }
    return found
  }

  const lockAndDiscardReplacedWork = (project: ProjectId, requirement: Requirement) =>
    state.transaction(async (transaction) => {
      const locked = await transaction.apply(project, {
        type: "requirement.locked",
        payload: { requirement: requirement.id },
      })
      if (!locked.ok) return locked
      return changes.discardWorkOfReplacedRequirement(transaction, project, requirement)
    })

  const readLockedRequirement = async (project: ProjectId, id: RequirementId) => {
    const found = await state.requirement(project, id)
    if (!found.ok) throw new Error(`requirement ${id} was just locked but is not there`)
    return found.value
  }

  return {
    async lock(project: ProjectId, id: RequirementId): Promise<Result<Requirement, LockError>> {
      const draft = await findDraft(project, id)
      if (!draft.ok) return draft
      if (draft.value.structured === undefined) {
        return failure({ kind: "NotStructured", requirement: id })
      }
      const lockedInTransaction = await lockAndDiscardReplacedWork(project, draft.value)
      if (!lockedInTransaction.ok) return lockedInTransaction
      return success(await readLockedRequirement(project, id))
    },
  }
}
