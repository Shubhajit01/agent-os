import {
  type ProjectId,
  REPLACEABLE_REQUIREMENT_STATUSES,
  type Requirement,
  type TaskId,
  UNFINISHED_TASK_STATUSES,
} from "./domain.ts"
import { failure, success } from "./result.ts"
import type { ChangeManager, StateAccess } from "./services.ts"

/** The part of `ChangeManagerLive` that `req lock` calls, in plain TypeScript. */
export const makeChangeManager = (): ChangeManager => {
  const discardUnfinishedTasks = async (
    transaction: StateAccess,
    project: ProjectId,
    old: Requirement,
  ) => {
    const discarded: Array<TaskId> = []
    for (const task of await transaction.tasksOf(project, old.id)) {
      if (!UNFINISHED_TASK_STATUSES.includes(task.status)) continue
      const applied = await transaction.apply(project, {
        type: "task.discarded",
        payload: { task: task.id },
      })
      if (!applied.ok) return applied
      discarded.push(task.id)
    }
    return success(discarded)
  }

  return {
    async discardWorkOfReplacedRequirement(transaction, project, replacement) {
      if (replacement.replaces === undefined) return success([])
      const old = await transaction.requirement(project, replacement.replaces)
      if (!old.ok) throw new Error(`replaced requirement ${replacement.replaces} is not there`)
      if (!REPLACEABLE_REQUIREMENT_STATUSES.includes(old.value.status)) {
        return failure({ kind: "RequirementCannotBeReplaced", requirement: old.value.id })
      }
      const discarded = await discardUnfinishedTasks(transaction, project, old.value)
      if (!discarded.ok) return discarded
      const replaced = await transaction.apply(project, {
        type: "requirement.replaced",
        payload: { requirement: old.value.id, by: replacement.id },
      })
      if (!replaced.ok) return replaced
      return discarded
    },
  }
}
