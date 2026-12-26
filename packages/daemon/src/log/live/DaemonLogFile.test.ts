import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonLogEntry } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Duration, Effect, Fiber, Layer, Schema, Stream } from "effect"
import { Consent, DeviceGuard, DeviceGuardLive, HomeAt } from "../../device/index.ts"
import { StateError } from "../../state/index.ts"
import { DaemonLog } from "../DaemonLog.ts"
import { textOfLogEntry } from "../logText.ts"
import { makeDaemonLogFile } from "./DaemonLogFile.ts"
import { DaemonLoggerToFile } from "./DaemonLogger.ts"

let root: string
const logPath = () => join(root, "daemon.log")
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-log-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const run = <A, E>(
  body: (log: DaemonLog["Service"]) => Effect.Effect<A, E, DaemonLog>,
  bytesPerRead = 256 * 1024,
) => {
  const guard = DeviceGuardLive.pipe(
    Layer.provideMerge(HomeAt(root)),
    Layer.provideMerge(BunServices.layer),
  )
  const setUpHome = Effect.gen(function* () {
    const consent = Schema.decodeEffect(Consent)({
      via: "flag",
      at: new Date().toISOString(),
      adoptExisting: true,
    })
    yield* (yield* DeviceGuard).setup(yield* consent)
  })
  return Effect.runPromise(
    setUpHome.pipe(
      Effect.andThen(
        Effect.flatMap(DaemonLog, body).pipe(
          Effect.provide(makeDaemonLogFile({ timeBetweenReads: "5 millis", bytesPerRead })),
        ),
      ),
      Effect.provide(guard),
    ),
  )
}

const entryText = (message: string, minutesAgo = 0, details?: string) =>
  `${textOfLogEntry({
    at: DateTime.fromDateUnsafe(new Date(Date.now() - minutesAgo * 60_000)),
    level: "Info",
    message,
    ...(details === undefined ? {} : { details }),
  })}\n`

const messagesOf = (groups: Iterable<ReadonlyArray<DaemonLogEntry>>) =>
  [...groups].flat().map(({ message }) => message)

/** Follows until `count` entries came. */
const firstEntries = (log: DaemonLog["Service"], count: number) => {
  let seen = 0
  return log.follow.pipe(
    Stream.takeUntil((group) => {
      seen += group.length
      return seen >= count
    }),
    Stream.runCollect,
  )
}

const waitUntil = (isTrue: () => boolean) =>
  Effect.gen(function* () {
    while (!isTrue()) yield* Effect.sleep("2 millis")
  }).pipe(Effect.timeout("2 seconds"))

describe("DaemonLogFile", () => {
  test("follow gives what an earlier daemon wrote, then new lines", async () => {
    await writeFile(logPath(), entryText("from before"))
    const groups = await run((log) =>
      Effect.gen(function* () {
        const following = yield* Effect.forkChild(firstEntries(log, 2))
        yield* Effect.sleep("20 millis")
        yield* log.append(entryText("new"))
        return yield* Fiber.join(following)
      }),
    )
    expect(messagesOf(groups)).toEqual(["from before", "new"])
  })

  test("no log file yet: the first group is empty and comes at once", async () => {
    const groups = await run((log) => log.follow.pipe(Stream.take(1), Stream.runCollect))
    expect([...groups]).toEqual([[]])
  })

  test("a log read in many small parts loses, splits and repeats nothing", async () => {
    const written = Array.from({ length: 200 }, (_, n) => `entry ${n} é`)
    await writeFile(
      logPath(),
      written
        .map((message, n) => entryText(message, 0, n % 3 === 0 ? "why\n  é" : undefined))
        .join(""),
    )
    const groups = await run((log) => firstEntries(log, written.length), 200)
    const entries = [...groups].flat()
    expect(entries.map(({ message }) => message)).toEqual(written)
    expect(
      entries.every(({ details }, n) => details === (n % 3 === 0 ? "why\n  é" : undefined)),
    ).toBe(true)
  })

  test("a line that is only half written waits for its end", async () => {
    await writeFile(logPath(), `${entryText("whole")}2026-12-26T1`)
    const seen: Array<string> = []
    await run((log) =>
      Effect.gen(function* () {
        yield* Effect.forkChild(
          Stream.runForEach(log.follow, (group) =>
            Effect.sync(() => void seen.push(...group.map(({ message }) => message))),
          ),
        )
        yield* waitUntil(() => seen.length === 1)
        yield* Effect.promise(() => appendFile(logPath(), "8:25:33.123Z INFO    late\n"))
        yield* waitUntil(() => seen.length === 2)
      }),
    )
    expect(seen).toEqual(["whole", "late"])
  })

  test("a delete removes old entries with their details; a follower repeats and loses nothing", async () => {
    await writeFile(
      logPath(),
      `[18:25:33.123] INFO (#1): a line with no date\n${entryText("old", 40, "old details")}${entryText("kept", 20)}`,
    )
    const seen: Array<string> = []
    await run((log) =>
      Effect.gen(function* () {
        yield* Effect.forkChild(
          Stream.runForEach(log.follow, (group) =>
            Effect.sync(() => void seen.push(...group.map(({ message }) => message))),
          ),
        )
        yield* waitUntil(() => seen.length === 3)
        yield* log.deleteEntriesOlderThan(Duration.minutes(30))
        yield* log.append(entryText("after"))
        yield* waitUntil(() => seen.length === 4)
        const now = yield* firstEntries(log, 2)
        expect(messagesOf(now)).toEqual(["kept", "after"])
      }),
    )
    expect(seen.slice(1)).toEqual(["old", "kept", "after"])
  })

  test("a crash after a quiet hour stays, also when the next run started", async () => {
    const crash = "TypeError: boom\n      at run (main.ts:1:1)\n"
    for (const textOfTheNextRun of ["", entryText("started again")]) {
      await writeFile(logPath(), `${entryText("old", 60, "details")}${crash}${textOfTheNextRun}`)
      await run((log) => log.deleteEntriesOlderThan(Duration.minutes(30)))
      expect(await readFile(logPath(), "utf8")).toBe(`${crash}${textOfTheNextRun}`)
    }
  })

  test("a crash goes when the next entry with a time is old", async () => {
    await writeFile(logPath(), `TypeError: boom\n${entryText("old", 40)}${entryText("kept")}`)
    await run((log) => log.deleteEntriesOlderThan(Duration.minutes(30)))
    expect(await readFile(logPath(), "utf8")).toMatch(/^\S+ INFO {4}kept\n$/)
  })

  test("a delete with no entry to keep leaves an empty log", async () => {
    await writeFile(logPath(), entryText("old", 40))
    await run((log) => log.deleteEntriesOlderThan(Duration.minutes(30)))
    expect(await readFile(logPath(), "utf8")).toBe("")
  })
})

describe("DaemonLoggerToFile", () => {
  test("writes the message, the full cause and no secret, in a file only the user can read", async () => {
    await run(() =>
      Effect.logError("The plan failed", new StateError({ reason: "token=f00dfeedf00dfeed" })).pipe(
        Effect.provide(DaemonLoggerToFile),
      ),
    )
    expect(await readFile(logPath(), "utf8")).toMatch(
      /^\S+Z ERROR {3}The plan failed\n {2}StateError: token=\[hidden\]\n$/,
    )
    expect((await stat(logPath())).mode & 0o777).toBe(0o600)
  })
})
