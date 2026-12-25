import { AGENT_PRESETS, type Agent, AgentName } from "@agent-os/domain"

/** The presets (claude, codex) that are not added yet. Settings and Setup offer these. */
export const presetsNotAdded = (agents: ReadonlyArray<Agent>): ReadonlyArray<AgentName> =>
  Object.keys(AGENT_PRESETS)
    .filter((name) => !agents.some((agent) => agent.name === name))
    .map((name) => AgentName.make(name))
