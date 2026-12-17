import { Schema } from "effect"
import { TaskSpec } from "./Task.ts"

/** The most tasks one plan may have (slice 6a, owner decision 4). */
export const MAX_PLAN_TASKS = 30

/** A task's key inside one plan, such as `t1`. The Core gives real task IDs when it stores the plan. */
export const PlanTaskKey = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,31}$/)).pipe(
  Schema.brand("PlanTaskKey"),
)
export type PlanTaskKey = typeof PlanTaskKey.Type

/** One task of a plan draft: the spec and the keys of the tasks it waits for. */
export const PlanDraftTask = Schema.Struct({
  key: PlanTaskKey,
  ...TaskSpec.fields,
  dependsOn: Schema.Array(PlanTaskKey),
})
export type PlanDraftTask = typeof PlanDraftTask.Type

/**
 * A task DAG for one locked requirement, from the planning agent. It is also the
 * `outputSchema` of the planning prompt. Flat: tasks and dependencies only, no parent tasks
 * (owner decision 3). The schema checks the size; `Planner` checks the keys and that there is
 * no cycle (`InvalidPlan`).
 */
export const PlanDraft = Schema.Struct({
  tasks: Schema.Array(PlanDraftTask).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(MAX_PLAN_TASKS),
  ),
})
export type PlanDraft = typeof PlanDraft.Type
