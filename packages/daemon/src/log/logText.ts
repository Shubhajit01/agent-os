import type { DaemonLogEntry, DaemonLogLevel } from "@agent-os/domain"
import { DateTime, Option } from "effect"

const LEVEL_WORD: Readonly<Record<DaemonLogLevel, string>> = {
  Info: "INFO",
  Warning: "WARNING",
  Error: "ERROR",
}

const LEVEL_OF_WORD = new Map(
  Object.entries(LEVEL_WORD).map(([level, word]) => [word, level as DaemonLogLevel]),
)

const WIDTH_OF_LEVEL = "WARNING".length

const FIRST_LINE = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z) (INFO|WARNING|ERROR) +(.*)$/

const DETAILS_INDENT = "  "

/** An entry that the daemon's logger writes: it always has a time and a level. */
export type WrittenLogEntry = DaemonLogEntry & Required<Pick<DaemonLogEntry, "at" | "level">>

/**
 * One entry as text for the log file: the time (UTC), the level and the message on one line, then
 * the details, indented. `logEntriesOfText` reads it back.
 */
export const textOfLogEntry = (entry: WrittenLogEntry): string => {
  const level = LEVEL_WORD[entry.level].padEnd(WIDTH_OF_LEVEL)
  const firstLine = `${DateTime.formatIso(entry.at)} ${level} ${entry.message}`
  if (entry.details === undefined) return firstLine
  const details = entry.details.split("\n").map((line) => `${DETAILS_INDENT}${line}`)
  return [firstLine, ...details].join("\n")
}

const isPartOfTheEntryBefore = (line: string) => /^\s/.test(line)

const entryOfFirstLine = (line: string): DaemonLogEntry => {
  const [, time, levelWord, message] = FIRST_LINE.exec(line) ?? []
  const at = Option.getOrUndefined(DateTime.make(time ?? ""))
  const level = LEVEL_OF_WORD.get(levelWord ?? "")
  if (at === undefined || level === undefined || message === undefined) return { message: line }
  return { at: DateTime.toUtc(at), level, message }
}

/** The entries in whole lines of the log file. An indented line belongs to the entry above it. */
export const logEntriesOfText = (text: string): ReadonlyArray<DaemonLogEntry> => {
  const entries: Array<{ firstLine: string; details: Array<string> }> = []
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue
    const entryBefore = entries.at(-1)
    if (entryBefore !== undefined && isPartOfTheEntryBefore(line)) entryBefore.details.push(line)
    else entries.push({ firstLine: line, details: [] })
  }
  return entries.map(({ firstLine, details }) => ({
    ...entryOfFirstLine(firstLine),
    ...(details.length === 0
      ? {}
      : { details: details.map((line) => line.replace(DETAILS_INDENT, "")).join("\n") }),
  }))
}
