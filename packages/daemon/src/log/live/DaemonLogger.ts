import type { DaemonLogLevel } from "@agent-os/domain"
import { DateTime, Effect, Logger, type LogLevel } from "effect"
import { DaemonLog } from "../DaemonLog.ts"
import { textOfCause, textOfFailure } from "../failureText.ts"
import { hideSecrets } from "../hideSecrets.ts"
import { textOfLogEntry } from "../logText.ts"

const levelOf = (level: LogLevel.LogLevel): DaemonLogLevel => {
  if (level === "Error" || level === "Fatal") return "Error"
  return level === "Warn" ? "Warning" : "Info"
}

/**
 * One call of `Effect.log...` as text for the log file: the first line of the first value is the
 * message; its other lines, the other values and the full cause are the details. Secrets are hidden.
 */
const formatForDaemonLog = Logger.make(({ message, cause, logLevel, date }) => {
  const values: ReadonlyArray<unknown> = Array.isArray(message) ? message : [message]
  const texts = values.map((value) => (typeof value === "string" ? value : textOfFailure(value)))
  if (cause.reasons.length > 0) texts.push(textOfCause(cause))
  const [firstLine = "", ...otherLines] = hideSecrets(texts.join("\n")).trim().split("\n")
  return textOfLogEntry({
    at: DateTime.fromDateUnsafe(date),
    level: levelOf(logLevel),
    message: firstLine,
    ...(otherLines.length === 0 ? {} : { details: otherLines.join("\n") }),
  })
})

const terminalLogger = Logger.withConsoleLog(formatForDaemonLog)

/**
 * Writes to stdout. For a daemon with no log of its own yet (the setup daemon, and the moments before
 * and after the full daemon runs); `DaemonProcessLive` sends its stdout to a log file.
 */
export const DaemonLoggerToStdout = Logger.layer([terminalLogger])

const daemonLogFileLogger = Effect.flatMap(DaemonLog, (log) =>
  Logger.batched(formatForDaemonLog, {
    window: "200 millis",
    flush: (texts) => log.append(`${texts.join("\n")}\n`),
  }),
)

/** True for `agent-os daemon run` in a terminal: the developer reads the log there. */
const stdoutIsATerminal = () =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no API to ask if stdout is a terminal
  process.stdout.isTTY === true

/**
 * Writes to `DaemonLog`, and to the terminal when there is one. Not to stdout otherwise: that is the
 * same file, or the log of the setup daemon that ran before in this process.
 */
export const DaemonLoggerToFile = Logger.layer(
  stdoutIsATerminal() ? [daemonLogFileLogger, terminalLogger] : [daemonLogFileLogger],
)
