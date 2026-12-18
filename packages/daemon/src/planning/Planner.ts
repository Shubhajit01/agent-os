import type { AgentLaunch, InvalidPlan, OpenNode, PlanDraft, Requirement } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentAuthRequired, AgentProtocolError, AgentStartError } from "../agent/index.ts"

/**
 * The pending work of the project that a plan must fit (docs/task-graph.md, section 4).
 */
export interface OpenWork {
  /** Unfinished tasks of other requirements, with their facts: their contracts meet needs. */
  readonly tasks: ReadonlyArray<OpenNode>
  /** Locked requirements that are not planned yet: a hint only, no link. */
  readonly requirements: ReadonlyArray<Requirement>
}

/**
 * A locked requirement to tasks with facts, through an agent (docs/slice6-planning.md,
 * docs/task-graph.md). A domain service: it writes nothing; `Planning` stores the plan.
 */
export class Planner extends Context.Service<
  Planner,
  {
    /**
     * 1. AgentRuntime.open `launch` in `repo` with access `read-only`.
     * 2. prompt: the planning instructions, the requirement text and its structured form (not
     *    the chat), and the open work (the contracts of open tasks, the titles of unplanned
     *    requirements), with `outputSchema` = `PlanDraft`. Bad JSON: `AgentProtocolError`.
     * 3. `TaskGraph.derive` with the open tasks and the folders on `main`: V1 to V7, else
     *    `InvalidPlan` (with close contract names).
     * The agent stops when the turn ends.
     */
    readonly plan: (input: {
      readonly launch: AgentLaunch
      /** Absolute path of the project's repo: the agent reads it to plan. */
      readonly repo: string
      /** A `locked` requirement, with its structured form. */
      readonly requirement: Requirement
      readonly openWork: OpenWork
    }) => Effect.Effect<
      PlanDraft,
      InvalidPlan | AgentStartError | AgentProtocolError | AgentAuthRequired
    >
  }
>()("@agent-os/daemon/planning/Planner") {}
