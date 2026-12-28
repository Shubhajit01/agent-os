import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type AppRunStatus,
  type DaemonEvent,
  ProjectCommand,
  type ProjectId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Fiber, Layer, Schedule, Stream } from "effect"
import { DaemonEvents, DaemonEventsPubSub, makeStateDatabaseForTests } from "../../state/index.ts"
import { AppRunCommands } from "../AppRunCommands.ts"
import { AppRuns } from "../AppRuns.ts"
import { ProjectRegistry } from "../ProjectRegistry.ts"
import { AppRunCommandsSqlite } from "./AppRunCommandsSqlite.ts"
import { AppRunsLive } from "./AppRunsLive.ts"
import { ProjectRegistrySqlite } from "./ProjectRegistrySqlite.ts"

const P = `prj_01JF${"0".repeat(22)}` as ProjectId

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "app-runs-"))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const layer = AppRunsLive.pipe(
  Layer.provideMerge(AppRunCommandsSqlite),
  Layer.provideMerge(ProjectRegistrySqlite),
  Layer.provideMerge(DaemonEventsPubSub),
  Layer.provide(makeStateDatabaseForTests()),
  Layer.provide(BunServices.layer),
)

const run = <A, E>(
  body: Effect.Effect<A, E, AppRuns | AppRunCommands | ProjectRegistry | DaemonEvents>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* (yield* ProjectRegistry).save({
        id: P,
        repo: folder,
        name: "p",
        createdAt: DateTime.makeUnsafe("2026-12-28T00:00:00Z"),
        forge: { provider: "gitea", url: "http://forge", owner: "me", name: "p", branch: "main" },
      })
      return yield* body
    }).pipe(Effect.provide(layer)),
  )

const confirmAndStart = (command: string) =>
  Effect.gen(function* () {
    yield* (yield* AppRunCommands).confirm(P, ProjectCommand.make(command))
    yield* (yield* AppRuns).start(P)
  })

const statusWhen = (isThere: (status: AppRunStatus) => boolean) =>
  Effect.gen(function* () {
    const appRuns = yield* AppRuns
    return yield* appRuns
      .statusOf(P)
      .pipe(
        Effect.filterOrFail(isThere),
        Effect.retry(Schedule.spaced("20 millis")),
        Effect.timeout("5 seconds"),
      )
  })

const hasAddress = (status: AppRunStatus) =>
  status._tag === "Running" && status.address !== undefined

const isProcessAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const outputText = Effect.flatMap(AppRuns, (appRuns) =>
  Stream.runFold(
    appRuns.watchOutput(P),
    () => "",
    (all, { text }) => all + text,
  ),
)

describe("AppRunsLive", () => {
  test("no run without a confirmed command", async () => {
    const error = await run(Effect.flip(Effect.flatMap(AppRuns, (appRuns) => appRuns.start(P))))
    expect(error._tag).toBe("NoConfirmedAppRunCommand")
  })

  test("runs in the user's folder, gives the address, and stop ends every process", async () => {
    const seen = await run(
      Effect.gen(function* () {
        const appRuns = yield* AppRuns
        yield* confirmAndStart("sleep 30 & echo $! > child.pid; echo http://0.0.0.0:3000; wait")
        const running = yield* statusWhen(hasAddress)
        const again = yield* Effect.flip(appRuns.start(P))
        const watching = yield* Effect.forkChild(outputText)
        const childPid = Number(
          yield* Effect.promise(() => readFile(join(folder, "child.pid"), "utf8")),
        )
        yield* appRuns.stop(P)
        return {
          running,
          again,
          output: yield* Fiber.join(watching),
          stopped: yield* appRuns.statusOf(P),
          isChildAlive: isProcessAlive(childPid),
        }
      }),
    )
    expect(seen.running).toMatchObject({ _tag: "Running", address: "http://localhost:3000" })
    expect(seen.again._tag).toBe("AppAlreadyRunning")
    expect(seen.output).toBe("http://0.0.0.0:3000\n")
    expect(seen.stopped).toEqual({ _tag: "NotRunning", lastEnd: { _tag: "StoppedByUser" } })
    expect(seen.isChildAlive).toBe(false)
  })

  test("a command that ends keeps its exit code and output, and each change is an event", async () => {
    const published: Array<DaemonEvent> = []
    const seen = await run(
      Effect.gen(function* () {
        const events = yield* DaemonEvents
        yield* Effect.forkChild(
          Stream.runForEach(events.subscribe, (event) => Effect.sync(() => published.push(event))),
        )
        yield* Effect.yieldNow
        yield* confirmAndStart("echo broken >&2; exit 3")
        const ended = yield* statusWhen((status) => status._tag === "NotRunning")
        const output = yield* outputText
        yield* Effect.sleep("20 millis")
        return { ended, output }
      }),
    )
    expect(seen.ended).toEqual({
      _tag: "NotRunning",
      lastEnd: { _tag: "EndedWithCode", exitCode: 3 },
    })
    expect(seen.output).toBe("broken\n")
    expect(published.map((event) => event._tag)).toEqual(["AppRunChanged", "AppRunChanged"])
  })

  test("a folder that is gone: the run did not start", async () => {
    const status = await run(
      Effect.gen(function* () {
        yield* Effect.promise(() => rm(folder, { recursive: true }))
        yield* confirmAndStart("true")
        return yield* (yield* AppRuns).statusOf(P)
      }),
    )
    expect(status).toMatchObject({ _tag: "NotRunning", lastEnd: { _tag: "DidNotStart" } })
  })
})
