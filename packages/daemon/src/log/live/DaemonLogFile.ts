import type { DaemonLogEntry } from "@agent-os/domain"
import {
  DateTime,
  type Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Semaphore,
  Stream,
} from "effect"
import { DeviceGuard, Home } from "../../device/index.ts"
import { DaemonLog, DaemonLogFileError } from "../DaemonLog.ts"
import { logEntriesOfText } from "../logText.ts"

export interface DaemonLogFileOptions {
  /** How often a follower looks for new lines. */
  readonly timeBetweenReads?: Duration.Input
  /** How much of the file one group of entries is read from. */
  readonly bytesPerRead?: number
}

const LINE_BREAK = 10
const SPACE = 32
const TAB = 9

/**
 * Where a follower reads next, as a count of all bytes since the daemon started to write, so that a
 * delete at the start of the file does not move it.
 */
interface ReadPosition {
  readonly bytesRead: number
  readonly isFirstRead: boolean
}

const startsAnEntry = (byte: number | undefined) =>
  byte !== undefined && byte !== SPACE && byte !== TAB && byte !== LINE_BREAK

/**
 * How many of `bytes` hold whole entries. At the end of the file, that is up to the last line break.
 * Before it, the last entry can go on in the next read, so it is left for that. An entry longer
 * than one read is split.
 */
const lengthOfWholeEntries = (bytes: Uint8Array, isEndOfFile: boolean): number => {
  const lastLineEnd = bytes.lastIndexOf(LINE_BREAK) + 1
  if (isEndOfFile) return lastLineEnd
  for (let end = lastLineEnd; end > 0; end = bytes.lastIndexOf(LINE_BREAK, end - 2) + 1) {
    if (startsAnEntry(bytes[end])) return end
    if (end === 1) break
  }
  return lastLineEnd === 0 ? bytes.length : lastLineEnd
}

const TIME_AT_LINE_START = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/gm

const LINE_BREAK_BEFORE_AN_ENTRY = /\n(?=\S)/g

/**
 * How many bytes at the start of the file hold entries older than `oldestKept`. The age of a line
 * with no time (a crash) is not known: it stays until the next entry with a time is old. So the
 * crash that ended the last run is there after a restart. Latin-1 gives one character for each byte,
 * so a place in the text is a place in the file.
 */
const lengthOfEntriesBefore = (bytes: Uint8Array, oldestKept: string): number => {
  const text = new TextDecoder("latin1").decode(bytes)
  let startOfLastOldEntry: number | undefined
  for (const time of text.matchAll(TIME_AT_LINE_START)) {
    if (time[0] >= oldestKept) break
    startOfLastOldEntry = time.index
  }
  if (startOfLastOldEntry === undefined) return 0
  LINE_BREAK_BEFORE_AN_ENTRY.lastIndex = startOfLastOldEntry
  const endOfLastOldEntry = LINE_BREAK_BEFORE_AN_ENTRY.exec(text)?.index ?? text.lastIndexOf("\n")
  return endOfLastOldEntry + 1
}

/**
 * `DaemonLog` on `<home>/daemon.log`, mode 0600. The daemon's stdout and stderr go to the same file
 * (`DaemonProcessLive`), so a crash is in it too. Every write passes `DeviceGuard.allowWrite`.
 *
 * - A follower reads the file from its start, then looks for new lines while it is followed.
 * - A delete writes the kept lines over the same file, so the daemon's stdout stays connected to it.
 * - A lock keeps a read, a write and a delete of this daemon apart.
 */
export const makeDaemonLogFile = (options: DaemonLogFileOptions = {}) =>
  Layer.effect(
    DaemonLog,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const guard = yield* DeviceGuard
      const { logPath } = yield* Home
      const oneFileAccessAtATime = yield* Semaphore.make(1)
      const timeBetweenReads = options.timeBetweenReads ?? "300 millis"
      const bytesPerRead = options.bytesPerRead ?? 256 * 1024
      let deletedBytes = 0

      const logFileSize = fs.stat(logPath).pipe(
        Effect.map((info) => Number(info.size)),
        Effect.catchTag("PlatformError", (error) =>
          error.reason._tag === "NotFound" ? Effect.succeed(0) : Effect.fail(error),
        ),
      )

      const readBytes = (offset: number) =>
        fs.stream(logPath, { offset, bytesToRead: bytesPerRead }).pipe(
          Stream.runCollect,
          Effect.map((chunks) => new Uint8Array(Buffer.concat([...chunks]))),
        )

      /** The new whole entries after `position`, and the position after them. */
      const readEntriesAfter = (position: number) =>
        Effect.gen(function* () {
          const size = yield* logFileSize
          const placeInFile = Math.max(0, position - deletedBytes)
          // Smaller than what was read: another program emptied the file.
          const offset = placeInFile > size ? 0 : placeInFile
          if (offset === size) {
            return { entries: [], bytesRead: offset + deletedBytes, isEndOfFile: true }
          }
          const bytes = yield* readBytes(offset)
          const isEndOfFile = offset + bytes.length >= size
          const length = lengthOfWholeEntries(bytes, isEndOfFile)
          return {
            entries: logEntriesOfText(new TextDecoder().decode(bytes.subarray(0, length))),
            bytesRead: offset + length + deletedBytes,
            isEndOfFile,
          }
        }).pipe(
          oneFileAccessAtATime.withPermits(1),
          Effect.mapError((error) => new DaemonLogFileError({ reason: error.message })),
        )

      const waitForNextGroup = (position: ReadPosition) =>
        Effect.gen(function* () {
          let bytesRead = position.bytesRead
          while (true) {
            const read = yield* readEntriesAfter(bytesRead)
            bytesRead = read.bytesRead
            if (read.entries.length > 0 || position.isFirstRead) {
              const next: ReadPosition = { bytesRead, isFirstRead: false }
              return [[read.entries], Option.some(next)] as const
            }
            if (read.isEndOfFile) yield* Effect.sleep(timeBetweenReads)
          }
        })

      return DaemonLog.of({
        append: (text) =>
          guard.allowWrite(logPath).pipe(
            // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
            Effect.andThen(fs.writeFileString(logPath, text, { flag: "a", mode: 0o600 })),
            oneFileAccessAtATime.withPermits(1),
            Effect.ignore,
          ),

        follow: Stream.paginate<ReadPosition, ReadonlyArray<DaemonLogEntry>, DaemonLogFileError>(
          { bytesRead: 0, isFirstRead: true },
          waitForNextGroup,
        ),

        deleteEntriesOlderThan: (age) =>
          Effect.gen(function* () {
            if ((yield* logFileSize) === 0) return
            const oldestKept = DateTime.formatIso(
              DateTime.subtractDuration(yield* DateTime.now, age),
            )
            const bytes = yield* fs.readFile(logPath)
            const lengthToDelete = lengthOfEntriesBefore(bytes, oldestKept)
            if (lengthToDelete === 0) return
            yield* guard.allowWrite(logPath)
            // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
            yield* fs.writeFile(logPath, bytes.subarray(lengthToDelete))
            deletedBytes += lengthToDelete
          }).pipe(
            Effect.uninterruptible,
            oneFileAccessAtATime.withPermits(1),
            Effect.mapError((error) => new DaemonLogFileError({ reason: error.message })),
          ),
      })
    }),
  )

export const DaemonLogFile = makeDaemonLogFile()
