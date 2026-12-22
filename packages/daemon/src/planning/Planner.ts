import type {
  AgentLaunch,
  Contract,
  InvalidPlan,
  OpenNode,
  PlanDraft,
  Requirement,
  Task,
  TaskId,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentAuthRequired, AgentProtocolError, AgentStartError } from "../agent/index.ts"

/**
 * The pending work of the project that a plan must fit (docs/planning.md, "Pending work").
 */
export interface OpenWork {
  /** Unfinished tasks of other requirements, with their facts: their contracts meet needs. */
  readonly tasks: ReadonlyArray<OpenNode>
  /** Locked requirements that are not planned yet: a hint only, no link. */
  readonly requirements: ReadonlyArray<Requirement>
}

/**
 * A contract that a discarded task provided and that waiting tasks of other requirements need.
 * The plan of the replacement must provide it (slice 8, C7, rule V8).
 */
export interface ContractToProvideAgain {
  readonly contract: Contract
  readonly neededBy: ReadonlyArray<TaskId>
}

/**
 * What the planner gets when the requirement replaces an older one (slice 8, C8). The discarded
 * tasks are not in the open work.
 */
export interface ReplacementContext {
  /** The older requirement, with its structured form. */
  readonly replaced: Requirement
  /** Its `done` tasks: their code is on `main` already. */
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
     * The agent stops when the turn ends.
     */
    readonly plan: (input: {
      readonly launch: AgentLaunch
      /** Absolute path of the project's repo: the agent reads it to plan. */
      readonly repo: string
      /** A `locked` requirement, with its structured form. */
      readonly requirement: Requirement
      readonly openWork: OpenWork
      /** Set when the requirement replaces an older one (`ChangeManager.replacementContext`). */
      readonly replacement?: ReplacementContext
    }) => Effect.Effect<
      PlanDraft,
      InvalidPlan | AgentStartError | AgentProtocolError | AgentAuthRequired
    >
  }
>()("@agent-os/daemon/planning/Planner") {}
