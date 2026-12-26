import { AgentName, type ComputerSetup } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { canBeSignedIn } from "../utils/setup-choices.ts"

export interface AgentChoice {
  readonly isChosen: (agent: AgentName) => boolean
  readonly choose: (agent: AgentName, isChosen: boolean) => void
  readonly chosenAgents: Accessor<ReadonlyArray<AgentName>>
}

const FIRST_CHOICE = AgentName.make("claude")

/**
 * Which agents "Install" makes ready. While no agent is ready, the first choice is each agent that
 * the user has already: one that failed or needs a sign-in. With none, it is Claude Code.
 */
export function createAgentChoice(setup: Accessor<ComputerSetup>): AgentChoice {
  const [pickedByTheUser, setPickedByTheUser] = createSignal<ReadonlyMap<AgentName, boolean>>(
    new Map(),
  )
  const isAFirstChoice = (agent: AgentName) => {
    const { agents } = setup()
    if (agents.some(({ state }) => state._tag === "Ready")) return false
    const agentsOfTheUser = agents.filter(
      ({ state }) => state._tag === "Failed" || canBeSignedIn(state),
    )
    return agentsOfTheUser.length === 0
      ? agent === FIRST_CHOICE
      : agentsOfTheUser.some(({ name }) => name === agent)
  }
  const isChosen = (agent: AgentName) => pickedByTheUser().get(agent) ?? isAFirstChoice(agent)
  return {
    isChosen,
    choose: (agent, chosen) => setPickedByTheUser((picked) => new Map(picked).set(agent, chosen)),
    chosenAgents: () =>
      setup()
        .agents.filter(({ name, state }) => state._tag !== "Ready" && isChosen(name))
        .map(({ name }) => name),
  }
}
