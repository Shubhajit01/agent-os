import {
  agentDisplayName,
  type ComputerSetup,
  type SetupAgent,
  type SetupPartState,
} from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { dockerIsNeeded } from "./setup-choices.ts"
import type { SetupLineStatus } from "./setup-lines.ts"

const isReady = ({ state }: { readonly state: SetupPartState }) => state._tag === "Ready"

/** The steps of the setup guide: each part that is needed, and one step for all coding agents. */
export const countSetupSteps = (setup: ComputerSetup, forge: ForgeTarget | undefined) => {
  const neededParts = setup.parts.filter(
    ({ name }) => name !== "docker" || dockerIsNeeded(setup, forge),
  )
  const agentsStepIsReady = setup.agents.some(isReady)
  return {
    ready: neededParts.filter(isReady).length + (agentsStepIsReady ? 1 : 0),
    total: neededParts.length + 1,
  }
}

/**
 * The step of the coding agents: one ready agent is enough. It names the agents only when all of
 * them are ready; else the step is open and lists them, each with its own state.
 */
export const statusOfAgentsStep = (agents: ReadonlyArray<SetupAgent>): SetupLineStatus => {
  const someAgentIs = (tag: SetupPartState["_tag"]) =>
    agents.some(({ state }) => state._tag === tag)
  if (someAgentIs("InProgress")) return { mark: "Working", words: "" }
  if (agents.length > 0 && agents.every(isReady)) {
    return { mark: "Ready", words: agents.map(({ name }) => agentDisplayName(name)).join(", ") }
  }
  if (someAgentIs("Ready")) return { mark: "Ready", words: "" }
  return { mark: someAgentIs("Failed") ? "Failed" : "ToDo", words: "" }
}
