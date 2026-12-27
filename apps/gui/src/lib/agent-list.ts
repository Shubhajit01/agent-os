import type { Agent } from "@agent-os/domain"
import type { DaemonQuestion } from "./kept-answers.ts"

/** The agents that the user added. */
export const agentListQuestion: DaemonQuestion<ReadonlyArray<Agent>> = {
  key: "agents",
  ask: (daemon) => daemon["agent.list"](),
}
