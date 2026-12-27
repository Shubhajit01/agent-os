import { DaemonClient } from "@agent-os/daemon"
import {
  type ProjectId,
  RequirementId,
  requirementNumberFromText,
  TaskId,
  taskNumberFromText,
} from "@agent-os/domain"
import { Effect, Schema } from "effect"
import { userError } from "../output/Explain.ts"

/** The requirement that the user names by its number (`REQ-3`) or its ID. */
export const findRequirement = (project: ProjectId, numberOrId: string) =>
  Effect.gen(function* () {
    const number = requirementNumberFromText(numberOrId)
    if (number === undefined && !Schema.is(RequirementId)(numberOrId)) {
      return yield* userError(`Not a requirement number such as REQ-3: ${numberOrId}`)
    }
    const requirements = yield* (yield* DaemonClient).requirementList(project)
    const found = requirements.find(
      (requirement) => requirement.number === number || requirement.id === numberOrId,
    )
    if (found !== undefined) return found
    return yield* userError(`No requirement ${numberOrId} in this project. See: agent-os req list`)
  })

/** The task that the user names by its number (`TASK-12`) or its ID. */
export const findTask = (project: ProjectId, numberOrId: string) =>
  Effect.gen(function* () {
    const number = taskNumberFromText(numberOrId)
    if (number === undefined && !Schema.is(TaskId)(numberOrId)) {
      return yield* userError(`Not a task number such as TASK-12: ${numberOrId}`)
    }
    const tasks = yield* (yield* DaemonClient).taskList(project)
    const found = tasks.find((task) => task.number === number || task.id === numberOrId)
    if (found !== undefined) return found
    return yield* userError(`No task ${numberOrId} in this project. See: agent-os tasks`)
  })
