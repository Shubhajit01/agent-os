import { describe, expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, FileSystem, Layer } from "effect"
import { Home } from "../../src/platform/Home.ts"
import { HomeAt, HomeLive, resolveHomeRoot } from "../../src/platform/HomeLive.ts"

const getHome = Effect.gen(function* () {
  return yield* Home
})

const withEnv = (env: Record<string, string>) =>
  ConfigProvider.layer(ConfigProvider.fromEnv({ env }))

const run = <A, E>(effect: Effect.Effect<A, E, BunServices.BunServices | FileSystem.FileSystem>) =>
  Effect.runPromise(Effect.provide(effect, BunServices.layer))

describe("resolveHomeRoot", () => {
  test("uses AGENT_OS_HOME when set, made absolute", async () => {
    const root = await run(
      resolveHomeRoot.pipe(Effect.provide(withEnv({ AGENT_OS_HOME: "rel/home", HOME: "/u" }))),
    )
    expect(root).toBe(`${process.cwd()}/rel/home`)
  })

  test("falls back to $HOME/.agent-os when AGENT_OS_HOME is unset or blank", async () => {
    const unset = await run(resolveHomeRoot.pipe(Effect.provide(withEnv({ HOME: "/u" }))))
    const blank = await run(
      resolveHomeRoot.pipe(Effect.provide(withEnv({ AGENT_OS_HOME: " ", HOME: "/u" }))),
    )
    expect(unset).toBe("/u/.agent-os")
    expect(blank).toBe("/u/.agent-os")
  })

  test("fails when neither variable is set", async () => {
    const exit = await Effect.runPromiseExit(
      resolveHomeRoot.pipe(Effect.provide(Layer.merge(BunServices.layer, withEnv({})))),
    )
    expect(exit._tag).toBe("Failure")
  })
})

describe("HomeAt", () => {
  test("gives the paths under the root", async () => {
    const root = "/tmp/agent-os-home-paths"
    const home = await run(getHome.pipe(Effect.provide(HomeAt(root))))
    expect(home.root).toBe(root)
    expect(home.socketPath).toBe(`${root}/daemon.sock`)
    expect(home.pidPath).toBe(`${root}/daemon.pid`)
    expect(home.logPath).toBe(`${root}/daemon.log`)
    expect(home.projectsDir).toBe(`${root}/projects`)
    expect(home.projectDir("prj_X")).toBe(`${root}/projects/prj_X`)
  })

  test("never creates the folder (device guard rule 1)", async () => {
    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const tmp = yield* fs.makeTempDirectoryScoped()
          const root = `${tmp}/not-made`
          yield* getHome.pipe(Effect.provide(HomeAt(root)))
          expect(yield* fs.exists(root)).toBe(false)
        }),
      ),
    )
  })
})

describe("HomeLive", () => {
  test("reads AGENT_OS_HOME from config", async () => {
    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const tmp = yield* fs.makeTempDirectoryScoped()
          const home = yield* getHome.pipe(
            Effect.provide(HomeLive.pipe(Layer.provide(withEnv({ AGENT_OS_HOME: tmp })))),
          )
          expect(home.root).toBe(tmp)
        }),
      ),
    )
  })
})
