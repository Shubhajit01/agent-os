import type { SettingKey } from "@agent-os/domain"
import type { DateTime } from "effect"
import { howLongAgo } from "@/lib/how-long-ago.ts"

const count = (amount: number, unit: string) => `${amount} ${unit}${amount === 1 ? "" : "s"}`

/** "30 minutes", "1 hour", "2 hours 30 minutes". */
export const durationInWords = (minutes: number): string => {
  const hours = Math.floor(minutes / 60)
  const restOfMinutes = minutes % 60
  return [
    ...(hours === 0 ? [] : [count(hours, "hour")]),
    ...(restOfMinutes === 0 ? [] : [count(restOfMinutes, "minute")]),
  ].join(" ")
}

/** "Started 2 h ago", "Started 5 min ago", "Started just now". */
export const startedAgo = (startedAt: DateTime.Utc, now: Date): string =>
  `Started ${howLongAgo(startedAt, now)}`

/** Each setting by the name that the user knows it by. */
export const SETTING_NAMES: Readonly<Record<SettingKey, string>> = {
  "execution.parallel": "Agents at once",
  "execution.leaseSeconds": "Seconds that a claim on a task lasts",
  "execution.heartbeatSeconds": "Seconds between two signs of life of a task",
  "execution.attemptTokenLimit": "Most tokens for one try of a task",
  "review.merge": "Who merges",
  "review.pollSeconds": "Seconds between two checks of pull requests",
  "alerts.desktop": "Desktop alerts",
  "log.keptForMinutes": "How long the log is kept",
}

/** A setting's value as its text, in words: "auto" of "Who merges" is "Agent OS, when checks pass". */
export const settingValueInWords = (key: SettingKey, value: string): string => {
  switch (key) {
    case "review.merge":
      return value === "auto" ? "Agent OS, when checks pass" : "You, in the forge"
    case "alerts.desktop":
      return value === "on" ? "On" : "Off"
    case "log.keptForMinutes":
      return durationInWords(Number(value))
    case "execution.attemptTokenLimit":
      return value === "noLimit" ? "No limit" : Number(value).toLocaleString("en-US")
    default:
      return value
  }
}
