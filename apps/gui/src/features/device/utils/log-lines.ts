import type { DaemonLogEntry, DaemonLogLevel } from "@agent-os/domain"
import { textInPartsOf } from "@/lib/text-parts.ts"

/** One line of the log on the screen. A long entry has more than one. */
export interface LogLine {
  /** Only on the first line of an entry that has them. */
  readonly at?: Date
  readonly level?: DaemonLogLevel
  readonly text: string
  readonly isDetail: boolean
}

const withSpacesForTabs = (text: string) => text.replaceAll("\t", "    ")

/** The lines of one entry, each with at most `charactersPerLine` characters of its text. */
export const linesOfLogEntry = (
  entry: DaemonLogEntry,
  charactersPerLine: number,
): ReadonlyArray<LogLine> => {
  const [firstPart = "", ...otherParts] = textInPartsOf(
    withSpacesForTabs(entry.message),
    charactersPerLine,
  )
  const details = withSpacesForTabs(entry.details ?? "")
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

/** "18:25:33", in the time zone of this computer. */
export const timeOfLogLine = (at: Date): string => at.toLocaleTimeString("en-GB")
