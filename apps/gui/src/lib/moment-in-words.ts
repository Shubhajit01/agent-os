interface Moment {
  readonly epochMilliseconds: number
}

const timeOfDayInWords = (at: Date) =>
  at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })

/** "at 11:30 PM" for a time today, else "on Thu, Dec 31 at 10:00 AM", in the reader's time zone. */
export const momentInWords = (moment: Moment, now: Date = new Date()): string => {
  const at = new Date(moment.epochMilliseconds)
  const time = `at ${timeOfDayInWords(at)}`
  if (at.toDateString() === now.toDateString()) return time
  const day = at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  return `on ${day} ${time}`
}
