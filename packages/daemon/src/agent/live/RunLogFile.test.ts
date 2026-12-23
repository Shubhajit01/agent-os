import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { appendFile, mkdtemp, readFile, rm, stat, utimes } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AgentUpdate, ProjectId, TaskId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Effect, Fiber, Layer, Stream } from "effect"
import { DeviceGuard, Home, WriteOutsideAllowed } from "../../device/index.ts"
import { RunLog } from "../RunLog.ts"
import { RUNS_DIR, RunLogFile } from "./RunLogFile.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-runlog-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const P = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const T = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV" as TaskId
const msg = (text: string): AgentUpdate => ({ _tag: "Message", text })
const fileOf = (attempt: number) => join(root, RUNS_DIR, P, T, `${attempt}.jsonl`)

const layer = () =>
  RunLogFile.pipe(
    Layer.provide([
      Layer.succeed(Home, {
        root,
        socketPath: join(root, "daemon.sock"),
        pidPath: join(root, "daemon.pid"),
        logPath: join(root, "daemon.log"),
      }),
      Layer.succeed(DeviceGuard, {
        state: Effect.succeed("ready" as const),
        setup: () => Effect.void,
        ensureReady: Effect.void,
        removeHome: () => Effect.die("unused"),
        allowWrite: (path) =>
          path.startsWith(`${root}/`)
            ? Effect.void
            : Effect.fail(new WriteOutsideAllowed({ path })),
      }),
      BunServices.layer,
    ]),
  )

const run = <A, E>(body: Effect.Effect<A, E, RunLog>) =>
  Effect.runPromise(body.pipe(Effect.provide(layer())))

const texts = (entries: ReadonlyArray<{ readonly update: AgentUpdate }>) =>
  entries.map((e) => (e.update._tag === "Message" ? e.update.text : "?"))

describe("RunLogFile", () => {
  test("write appends JSONL lines (0600 in a 0700 folder); an ended attempt streams its past", async () => {
    const result = await run(
      Effect.gen(function* () {
        const log = yield* RunLog
        yield* log.write(P, T, 1, msg("one"))
        yield* log.write(P, T, 1, msg("two"))
        yield* log.finish(P, T, 1)
        return texts(yield* Stream.runCollect(log.follow(P, T, 1)))
      }),
    )
    expect(result).toEqual(["one", "two"])
    const lines = (await readFile(fileOf(1), "utf8")).trim().split("\n")
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ update: { _tag: "Message", text: "one" } })
    expect((await stat(fileOf(1))).mode & 0o777).toBe(0o600)
    expect((await stat(join(root, RUNS_DIR, P, T))).mode & 0o777).toBe(0o700)
  })

  test("follow of a live attempt: past lines, then live lines, no line twice, ends at finish", async () => {
    const result = await run(
      Effect.gen(function* () {
        const log = yield* RunLog
        yield* log.write(P, T, 2, msg("a"))
        const fiber = yield* Effect.forkChild(Stream.runCollect(log.follow(P, T, 2)))
        yield* Effect.yieldNow
        yield* log.write(P, T, 2, msg("b"))
        yield* log.write(P, T, 2, msg("c"))
        yield* log.finish(P, T, 2)
        return texts(yield* Fiber.join(fiber))
      }),
    )
    expect(result).toEqual(["a", "b", "c"])
  })

  test("follow while lines are written: every line, in order", async () => {
    const result = await run(
      Effect.gen(function* () {
        const log = yield* RunLog
        yield* log.write(P, T, 3, msg("0"))
        const writer = yield* Effect.forkChild(
          Effect.forEach(
            Array.from({ length: 50 }, (_, i) => i + 1),
            (i) => log.write(P, T, 3, msg(String(i))),
          ),
        )
        const fiber = yield* Effect.forkChild(Stream.runCollect(log.follow(P, T, 3)))
        yield* Fiber.join(writer)
        yield* log.finish(P, T, 3)
        return texts(yield* Fiber.join(fiber))
      }),
    )
    expect(result).toEqual(Array.from({ length: 51 }, (_, i) => String(i)))
  })

  test("no file: an empty stream; a torn last line is skipped; attempts are listed in order", async () => {
    const result = await run(
      Effect.gen(function* () {
        const log = yield* RunLog
        const none = texts(yield* Stream.runCollect(log.follow(P, T, 9)))
        yield* log.write(P, T, 10, msg("x"))
        yield* log.write(P, T, 2, msg("y"))
        yield* log.finish(P, T, 10)
        yield* log.finish(P, T, 2)
        yield* Effect.promise(() => appendFile(fileOf(10), '{"at":"2026-'))
        const torn = texts(yield* Stream.runCollect(log.follow(P, T, 10)))
        return { none, torn, attempts: yield* log.attempts(P, T) }
      }),
    )
    expect(result).toEqual({ none: [], torn: ["x"], attempts: [2, 10] })
  })

  test("prune removes old files and empty task folders, keeps new ones and live attempts", async () => {
    const result = await run(
      Effect.gen(function* () {
        const log = yield* RunLog
        yield* log.write(P, T, 1, msg("old"))
        yield* log.finish(P, T, 1)
        yield* log.write(P, T, 2, msg("new"))
        yield* log.finish(P, T, 2)
        yield* log.write(P, T, 3, msg("live old"))
        const old = new Date(Date.now() - 20 * 24 * 3600 * 1000)
        yield* Effect.promise(() => utimes(fileOf(1), old, old))
        yield* Effect.promise(() => utimes(fileOf(3), old, old))
        const removed = yield* log.prune("14 days")
        return { removed, attempts: yield* log.attempts(P, T) }
      }),
    )
    expect(result).toEqual({ removed: 1, attempts: [2, 3] })
  })
})
