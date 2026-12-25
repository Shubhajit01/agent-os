import { type Agent, launchName } from "@agent-os/domain"
import { DateTime } from "effect"

/** "started 2 h ago", "started 5 min ago", "started just now". */
export const startedAgo = (startedAt: DateTime.Utc, now: Date): string => {
  const minutes = Math.floor((now.getTime() - DateTime.toEpochMillis(startedAt)) / 60_000)
  if (minutes < 1) return "started just now"
  if (minutes < 60) return `started ${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `started ${hours} h ago`
  return `started ${Math.floor(hours / 24)} days ago`
}

/** The line under an agent's name: its launch, and "default" for the default one. */
export const agentDetail = (agent: Agent): string =>
  [launchName(agent.launch), ...(agent.isDefault ? ["default"] : [])].join(" · ")
