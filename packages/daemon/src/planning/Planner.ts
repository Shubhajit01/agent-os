import type { AgentLaunch, InvalidPlan, PlanDraft, Requirement } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentAuthRequired, AgentProtocolError, AgentStartError } from "../agent/index.ts"

/**
 * A locked requirement to a task DAG, through an agent (docs/slice6-planning.md). A domain
 * service: it writes nothing; `Planning` stores the plan.
 */
export class Planner extends Context.Service<
  Planner,
  {
    /**
     * 1. AgentRuntime.open `launch` in `repo` with access `read-only`.
     * 2. prompt: the planning instructions, the requirement text and its structured form (not
     *    the chat), with `outputSchema` = `PlanDraft`. Decode `TurnEnded.result` (bad JSON:
     *    `AgentProtocolError`).
     * 3. Check the draft: unique keys, each dependency names a key of the draft, no cycle
     *    (invariant 2). Else `InvalidPlan`.
     * The agent stops when the turn ends.
     */
    readonly plan: (input: {
      readonly launch: AgentLaunch
      /** Absolute path of the project's repo: the agent reads it to plan. */
      readonly repo: string
      /** A `locked` requirement, with its structured form. */
      readonly requirement: Requirement
    }) => Effect.Effect<
      PlanDraft,
      InvalidPlan | AgentStartError | AgentProtocolError | AgentAuthRequired
    >
  }
>()("@agent-os/daemon/planning/Planner") {}
