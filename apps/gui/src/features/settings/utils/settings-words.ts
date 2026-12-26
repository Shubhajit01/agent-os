import { DateTime } from "effect"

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
export const startedAgo = (startedAt: DateTime.Utc, now: Date): string => {
  const minutes = Math.floor((now.getTime() - DateTime.toEpochMillis(startedAt)) / 60_000)
  if (minutes < 1) return "Started just now"
  if (minutes < 60) return `Started ${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `Started ${hours} h ago`
  return `Started ${Math.floor(hours / 24)} days ago`
}
