import { Schema } from "effect"
import { RequirementId } from "./Ids.ts"
import { TaskSpec } from "./Task.ts"

/** The most tasks one plan may have (slice 6a, owner decision 4). */
export const MAX_PLAN_TASKS = 30

/** A task's key inside one plan, such as `t1`. The Core gives real task IDs when it stores the plan. */
export const PlanTaskKey = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,31}$/)).pipe(
  Schema.brand("PlanTaskKey"),
)
export type PlanTaskKey = typeof PlanTaskKey.Type

/**
 * One task of a plan draft: a key and the spec with its facts. No edges: code derives them
 * from the facts (`TaskGraph.derive`).
 */
export const PlanDraftTask = Schema.Struct({
  key: PlanTaskKey,
  ...TaskSpec.fields,
})
export type PlanDraftTask = typeof PlanDraftTask.Type

/**
 * The tasks of one locked requirement, from the planning agent, with their facts. Flat: no
 * parent tasks. The schema checks the size; `TaskGraph.derive` checks the rest (V1 to V7) and
 * makes the edges (`InvalidPlan`).
 */
export const PlanDraft = Schema.Struct({
  tasks: Schema.Array(PlanDraftTask).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(MAX_PLAN_TASKS),
  ),
})
export type PlanDraft = typeof PlanDraft.Type

/**
 * How the last plan of one requirement goes, or how it ended. The daemon keeps it in memory: after a
 * restart no plan runs, and a requirement that is still `locked` can be planned again.
 */
export const PlanningProgress = Schema.Union([
  /** The agent makes the plan now. */
  Schema.TaggedStruct("AgentPlans", {
    requirement: RequirementId,
    since: Schema.DateTimeUtcFromString,
  }),
  /** The tasks are stored. At Careful they wait for the user's approval. */
  Schema.TaggedStruct("TasksPlanned", { requirement: RequirementId, taskCount: Schema.Int }),
  /** No task is stored. `errorCode` is the error's tag (`AgentAuthRequired`), `message` its text. */
  Schema.TaggedStruct("PlanningFailed", {
    requirement: RequirementId,
    errorCode: Schema.String,
    message: Schema.String,
  }),
  /** No task is stored, and nothing is wrong: the user cancelled the requirement while it was planned. */
  Schema.TaggedStruct("PlanningStopped", { requirement: RequirementId }),
])
export type PlanningProgress = typeof PlanningProgress.Type
