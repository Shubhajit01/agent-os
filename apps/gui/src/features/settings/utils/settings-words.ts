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
