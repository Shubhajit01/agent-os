import { DateTime } from "effect"

/** "2 h ago", "5 min ago", "just now". */
export const howLongAgo = (moment: DateTime.Utc, now: Date): string => {
  const minutes = Math.floor((now.getTime() - DateTime.toEpochMillis(moment)) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.floor(hours / 24)} days ago`
}
