import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ProjectCommand, type ProjectId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Option } from "effect"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { AppRunCommands } from "../AppRunCommands.ts"
import { ProjectRegistry } from "../ProjectRegistry.ts"
import { AppRunCommandsSqlite } from "./AppRunCommandsSqlite.ts"
import { ProjectRegistrySqlite } from "./ProjectRegistrySqlite.ts"

const P = `prj_01JF${"0".repeat(22)}` as ProjectId

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "app-run-commands-"))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const run = <A, E>(body: Effect.Effect<A, E, AppRunCommands | ProjectRegistry>) =>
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
    }).pipe(
      Effect.provide(
        AppRunCommandsSqlite.pipe(
          Layer.provideMerge(ProjectRegistrySqlite),
          Layer.provide(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

test("none, then found in the files, then confirmed until the user clears it", async () => {
  const seen = await run(
    Effect.gen(function* () {
      const commands = yield* AppRunCommands
      const empty = yield* commands.commandStateOf(P)
      yield* Effect.promise(() => writeFile(join(folder, "Cargo.toml"), ""))
      const found = yield* commands.commandStateOf(P)
      yield* commands.confirm(P, ProjectCommand.make("make serve"))
      yield* commands.confirm(P, ProjectCommand.make("make dev"))
      const confirmed = yield* commands.commandStateOf(P)
      yield* commands.forgetConfirmed(P)
      const cleared = yield* commands.confirmedCommandOf(P)
      return { empty, found, confirmed, cleared }
    }),
  )
  expect(seen).toEqual({
    empty: { _tag: "NoAppRunCommandFound" },
    found: { _tag: "WaitingForUserToConfirm", found: ProjectCommand.make("cargo run") },
    confirmed: { _tag: "Confirmed", command: ProjectCommand.make("make dev") },
    cleared: Option.none(),
  })
})

test("a forgotten project loses its command; an unknown one is ProjectNotFound", async () => {
  const seen = await run(
    Effect.gen(function* () {
      const commands = yield* AppRunCommands
      yield* commands.confirm(P, ProjectCommand.make("make dev"))
      yield* (yield* ProjectRegistry).forget(P)
      return {
        afterForget: yield* commands.confirmedCommandOf(P),
        error: yield* Effect.flip(commands.commandStateOf(P)),
      }
    }),
  )
  expect(seen.afterForget).toEqual(Option.none())
  expect(seen.error._tag).toBe("ProjectNotFound")
})
