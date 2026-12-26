import { type Agent, launchName } from "@agent-os/domain"
import { DateTime } from "effect"

/** "Started 2 h ago", "Started 5 min ago", "Started just now". */
export const startedAgo = (startedAt: DateTime.Utc, now: Date): string => {
  const minutes = Math.floor((now.getTime() - DateTime.toEpochMillis(startedAt)) / 60_000)
  if (minutes < 1) return "Started just now"
  if (minutes < 60) return `Started ${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `Started ${hours} h ago`
  return `Started ${Math.floor(hours / 24)} days ago`
}

/** How Agent OS starts an agent, in a few words. */
export const agentDetail = (agent: Agent): string => launchName(agent.launch)
