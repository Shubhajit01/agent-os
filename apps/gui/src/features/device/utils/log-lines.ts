import type { DaemonLogEntry, DaemonLogLevel } from "@agent-os/domain"

/** One line of the log on the screen. A long entry has more than one. */
export interface LogLine {
  /** Only on the first line of an entry that has them. */
  readonly at?: Date
  readonly level?: DaemonLogLevel
  readonly text: string
  readonly isDetail: boolean
}

const SPACES_OF_A_TAB = "    "

/** Whole characters only: an emoji is not cut in two. */
const textInPartsOf = (text: string, charactersPerLine: number): ReadonlyArray<string> => {
  if (text.length <= charactersPerLine) return [text]
  const characters = Array.from(text)
  const parts: Array<string> = []
  for (let start = 0; start < characters.length; start += charactersPerLine) {
    parts.push(characters.slice(start, start + charactersPerLine).join(""))
  }
  return parts
}

/** The lines of one entry, each with at most `charactersPerLine` characters of its text. */
export const linesOfLogEntry = (
  entry: DaemonLogEntry,
  charactersPerLine: number,
): ReadonlyArray<LogLine> => {
  const [firstPart = "", ...otherParts] = textInPartsOf(entry.message, charactersPerLine)
  const details = (entry.details ?? "")
    .replaceAll("\t", SPACES_OF_A_TAB)
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => textInPartsOf(line, charactersPerLine))
  return [
    {
      ...(entry.at === undefined ? {} : { at: new Date(entry.at.epochMilliseconds) }),
      ...(entry.level === undefined ? {} : { level: entry.level }),
      text: firstPart,
      isDetail: false,
    },
    ...otherParts.map((text) => ({ text, isDetail: false })),
    ...details.map((text) => ({ text, isDetail: true })),
  ]
}

const twoDigits = (value: number) => String(value).padStart(2, "0")

/** "18:25:33", in the time zone of this computer. */
export const timeOfLogLine = (at: Date): string =>
  [at.getHours(), at.getMinutes(), at.getSeconds()].map(twoDigits).join(":")
