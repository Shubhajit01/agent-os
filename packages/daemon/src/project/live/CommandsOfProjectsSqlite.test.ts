import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ProjectCommand, type ProjectCommands, type ProjectId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Option } from "effect"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { CommandsOfProjects } from "../CommandsOfProjects.ts"
import { ProjectRegistry } from "../ProjectRegistry.ts"
import { CommandsOfProjectsSqlite } from "./CommandsOfProjectsSqlite.ts"
import { ProjectRegistrySqlite } from "./ProjectRegistrySqlite.ts"

const P = `prj_01JF${"0".repeat(22)}` as ProjectId
const UNKNOWN_PROJECT = `prj_01JF${"1".repeat(22)}` as ProjectId

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "commands-"))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const run = <A, E>(body: Effect.Effect<A, E, CommandsOfProjects | ProjectRegistry>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* (yield* ProjectRegistry).save({
        id: P,
        repo: folder,
        name: "p",
        createdAt: DateTime.makeUnsafe("2026-12-27T00:00:00Z"),
        forge: { provider: "gitea", url: "http://forge", owner: "me", name: "p", branch: "main" },
      })
      return yield* body
    }).pipe(
      Effect.provide(
        CommandsOfProjectsSqlite.pipe(
          Layer.provideMerge(ProjectRegistrySqlite),
          Layer.provide(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

const commandsFoundWith = async (files: Readonly<Record<string, string>>) => {
  for (const [name, text] of Object.entries(files)) await writeFile(join(folder, name), text)
  return run(Effect.flatMap(CommandsOfProjects, (commands) => commands.stateOf(P)))
}
const packageJson = (scripts: Record<string, string>) => JSON.stringify({ name: "p", scripts })

describe("CommandsOfProjectsSqlite", () => {
  test("nothing is confirmed until the user confirms; then the last yes counts", async () => {
    const commands = (check: string): ProjectCommands => ({ checks: [ProjectCommand.make(check)] })
    const seen = await run(
      Effect.gen(function* () {
        const commandsOfProjects = yield* CommandsOfProjects
        const before = yield* commandsOfProjects.confirmedCommandsOf(P)
        yield* commandsOfProjects.confirm(P, commands("make lint"))
        yield* commandsOfProjects.confirm(P, commands("make test"))
        return {
          before,
          after: yield* commandsOfProjects.confirmedCommandsOf(P),
          state: yield* commandsOfProjects.stateOf(P),
        }
      }),
    )
    expect(seen).toEqual({
      before: Option.none(),
      after: Option.some(commands("make test")),
      state: { _tag: "Confirmed", commands: commands("make test") },
    })
  })

  test("an unknown project is ProjectNotFound; a forgotten project has no commands", async () => {
    const seen = await run(
      Effect.gen(function* () {
        const commandsOfProjects = yield* CommandsOfProjects
        const error = yield* Effect.flip(
          commandsOfProjects.confirm(UNKNOWN_PROJECT, { checks: [] }),
        )
        yield* commandsOfProjects.confirm(P, { checks: [] })
        yield* (yield* ProjectRegistry).forget(P)
        return { error, afterForget: yield* commandsOfProjects.confirmedCommandsOf(P) }
      }),
    )
    expect(seen.error._tag).toBe("ProjectNotFound")
    expect(seen.afterForget).toEqual(Option.none())
  })

  test("found: the lock file names the package manager; check stands for lint and typecheck", async () => {
    expect(
      await commandsFoundWith({
        "package.json": packageJson({ check: "c", lint: "l", typecheck: "t", test: "bun test" }),
        "bun.lock": "",
      }),
    ).toEqual({
      _tag: "WaitingForUserToConfirm",
      found: {
        install: ProjectCommand.make("bun install --frozen-lockfile"),
        checks: ["bun run check", "bun run test"].map((check) => ProjectCommand.make(check)),
      },
    })
  })

  test("found: Yarn 2 installs with --immutable; the empty test script of npm init is no check", async () => {
    expect(
      await commandsFoundWith({
        "package.json": packageJson({
          lint: "eslint .",
          test: 'echo "Error: no test specified" && exit 1',
        }),
        "yarn.lock": "",
        ".yarnrc.yml": "",
      }),
    ).toMatchObject({
      found: { install: "yarn install --immutable", checks: ["yarn run lint"] },
    })
  })

  test("found: nothing without a package.json that can be read, and no install without a lock file", async () => {
    const nothing = { _tag: "WaitingForUserToConfirm", found: { checks: [] } } as const
    expect(await commandsFoundWith({})).toEqual(nothing)
    expect(await commandsFoundWith({ "package.json": "{ broken" })).toEqual(nothing)
    expect(
      await commandsFoundWith({ "package.json": packageJson({ test: "node --test" }) }),
    ).toEqual({
      _tag: "WaitingForUserToConfirm",
      found: { checks: [ProjectCommand.make("npm run test")] },
    })
  })
})
