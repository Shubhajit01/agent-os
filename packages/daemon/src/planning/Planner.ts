import type { CycleDetected, StructuredRequirement, TaskId, TaskSpec } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentAuthRequired, AgentProtocolError, AgentStartError } from "../agent/index.ts"

export interface PlannedTask {
  /** Local key inside the plan; the Core gives real task IDs when it records the plan. */
  readonly key: string
  readonly parent: string | undefined
  readonly dependsOn: ReadonlyArray<string>
  readonly spec: TaskSpec
}

/** A plan is a DAG of tasks for one requirement version (ADR-4, invariant 2). */
export interface Plan {
  readonly tasks: ReadonlyArray<PlannedTask>
}

/** A locked requirement's structured form to a task DAG. Writes nothing; the use case applies `task.planned` changes. */
export class Planner extends Context.Service<
  Planner,
  {
    readonly plan: (
      requirement: StructuredRequirement,
      context: { readonly finished: ReadonlyArray<TaskId> },
    ) => Effect.Effect<
      Plan,
      CycleDetected | AgentStartError | AgentProtocolError | AgentAuthRequired
    >
  }
>()("@agent-os/daemon/planning/Planner") {}
