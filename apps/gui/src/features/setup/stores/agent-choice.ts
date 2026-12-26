import { AgentName, type ComputerSetup } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

export interface AgentChoice {
  readonly isChosen: (agent: AgentName) => boolean
  readonly choose: (agent: AgentName, isChosen: boolean) => void
  readonly chosenAgents: Accessor<ReadonlyArray<AgentName>>
}

const FIRST_CHOICE = AgentName.make("claude")

/** Which missing agents "Install" adds. Claude Code is chosen at first while there is no agent. */
export function createAgentChoice(setup: Accessor<ComputerSetup>): AgentChoice {
  const [pickedByTheUser, setPickedByTheUser] = createSignal<ReadonlyMap<AgentName, boolean>>(
    new Map(),
  )
  const hasNoAgent = () => setup().agents.every(({ state }) => state._tag !== "Ready")
  const isChosen = (agent: AgentName) =>
    pickedByTheUser().get(agent) ?? (agent === FIRST_CHOICE && hasNoAgent())
  return {
    isChosen,
    choose: (agent, chosen) => setPickedByTheUser((picked) => new Map(picked).set(agent, chosen)),
    chosenAgents: () =>
      setup()
        .agents.filter(({ name, state }) => state._tag !== "Ready" && isChosen(name))
        .map(({ name }) => name),
  }
}
