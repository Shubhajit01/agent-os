import type {
  AgentLaunch,
  ContractToProvideAgain,
  InvalidPlan,
  PlanDraft,
  Requirement,
  SessionModelRequest,
  Task,
  UnfinishedTask,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type {
  AgentAuthRequired,
  AgentProtocolError,
  AgentStartError,
  AgentUsageLimitReached,
  UsageRecorder,
} from "../agent/index.ts"

/**
 * The pending work of the project that a plan must fit (docs/planning.md, "Pending work").
 */
export interface UnfinishedWork {
  /** Unfinished tasks of other requirements, with their facts: their contracts meet needs. */
  readonly tasks: ReadonlyArray<UnfinishedTask>
  /** Locked requirements that are not planned yet: a hint only, no link. */
  readonly requirements: ReadonlyArray<Requirement>
}

/**
 * What the planner gets when the requirement replaces an older one (slice 8, C8). The discarded
 * tasks are not in the open work.
 */
export interface ReplacementContext {
  /** The older requirement, with its structured form. */
  readonly replaced: Requirement
  /** The `done` tasks of it and of each older form: their code is on `main` already. */
  readonly builtTasks: ReadonlyArray<Task>
  readonly contractsToProvideAgain: ReadonlyArray<ContractToProvideAgain>
}

/**
 * A locked requirement to tasks with facts, through an agent (docs/planning.md).
 * A domain service: it writes nothing; `Planning` stores the plan.
 */
export class Planner extends Context.Service<
  Planner,
  {
    /**
     * 1. AgentRuntime.open `launch` in `repo` with access `read-only`.
     * 2. prompt: the planning instructions, the requirement text and its structured form (not
     *    the chat), and the open work (the contracts of open tasks, the titles of unplanned
     *    requirements), with `outputSchema` = `PlanDraft`. Bad JSON: `AgentProtocolError`.
     *    With `replacement`, also the older requirement, what it built, and the contracts to
     *    provide again.
     * 3. `TaskGraph.derive` with the open tasks and the folders on `main`: V1 to V7 (and V8 with
     *    `replacement`), else `InvalidPlan` (with close contract names).
     * An answer that fails step 2 or 3 goes back to the agent once, in the same session.
     * The agent stops at the end.
     */
    readonly askAgentForTasks: (input: {
      readonly launch: AgentLaunch
      readonly recordUsage: UsageRecorder
      /** The model and effort for the planning session (`sessionModelRequestFor`). */
      readonly model: SessionModelRequest
      /** Absolute path of the project's repo: the agent reads it to plan. */
      readonly repo: string
      /** A `locked` requirement, with its structured form. */
      readonly requirement: Requirement
      readonly openWork: UnfinishedWork
      /** Set when the requirement replaces an older one (`ChangeManager.replacementContext`). */
      readonly replacement?: ReplacementContext
    }) => Effect.Effect<
      PlanDraft,
      | InvalidPlan
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | AgentUsageLimitReached
    >
  }
>()("@agent-os/daemon/planning/Planner") {}
