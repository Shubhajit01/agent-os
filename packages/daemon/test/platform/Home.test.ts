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
  test("makes the folder with mode 0700 and gives the paths under it", async () => {
    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const tmp = yield* fs.makeTempDirectoryScoped()
          const root = `${tmp}/nested/home`
          const home = yield* getHome.pipe(Effect.provide(HomeAt(root)))
          expect(home.root).toBe(root)
          expect(home.socketPath).toBe(`${root}/daemon.sock`)
          expect(home.pidPath).toBe(`${root}/daemon.pid`)
          expect(home.logPath).toBe(`${root}/daemon.log`)
          expect(home.projectDir("prj_X")).toBe(`${root}/prj_X`)
          const info = yield* fs.stat(root)
          expect(info.type).toBe("Directory")
          expect(Number(info.mode) & 0o777).toBe(0o700)
        }),
      ),
    )
  })

  test("tightens an existing folder to 0700", async () => {
    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const tmp = yield* fs.makeTempDirectoryScoped()
          yield* fs.chmod(tmp, 0o755)
          yield* getHome.pipe(Effect.provide(HomeAt(tmp)))
          expect(Number((yield* fs.stat(tmp)).mode) & 0o777).toBe(0o700)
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
