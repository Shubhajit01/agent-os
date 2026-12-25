import { DateTime } from "effect"

/** The rows of one day, newest first. */
export interface ActivityDay<Row> {
  readonly name: string
  readonly rows: ReadonlyArray<Row>
}

const dayKeyOf = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`

/** "Today", "Yesterday", or "Dec 23", in the user's time zone. */
export const dayNameOf = (at: Date, now: Date): string => {
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (dayKeyOf(at) === dayKeyOf(now)) return "Today"
  if (dayKeyOf(at) === dayKeyOf(yesterday)) return "Yesterday"
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

/** "13:38": the time of a row, in the user's time zone. */
export const timeOfDayOf = (at: DateTime.Utc): string =>
  new Date(DateTime.toEpochMillis(at)).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  })

/** Rows (already newest first) in days; a day keeps the order of its rows. */
export const groupRowsByDay = <Row>(
  rows: ReadonlyArray<Row>,
  atOf: (row: Row) => DateTime.Utc,
  now: Date,
): ReadonlyArray<ActivityDay<Row>> => {
  const days: Array<{ name: string; rows: Array<Row> }> = []
  for (const row of rows) {
    const name = dayNameOf(new Date(DateTime.toEpochMillis(atOf(row))), now)
    const last = days.at(-1)
    if (last?.name === name) last.rows.push(row)
    else days.push({ name, rows: [row] })
  }
  return days
}
