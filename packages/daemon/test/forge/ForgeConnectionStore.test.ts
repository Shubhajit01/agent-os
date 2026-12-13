import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ForgeConnection } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Option, Redacted } from "effect"
import { ForgeConnectionStore } from "../../src/forge/ForgeConnectionStore.ts"
import {
  FORGE_FILE,
  ForgeConnectionStoreLive,
  tokenKey,
} from "../../src/forge/ForgeConnectionStoreLive.ts"
import { DeviceGuard, WriteOutsideAllowed } from "../../src/platform/DeviceGuard.ts"
import { Home } from "../../src/platform/Home.ts"
import { SecretStore, SecretStoreError } from "../../src/platform/SecretStore.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-forge-store-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

/** A SecretStore in memory. `failSet` makes every set fail. */
const memorySecrets = (opts: { failSet?: boolean } = {}) => {
  const entries = new Map<string, string>()
  const layer = Layer.succeed(SecretStore, {
    backend: "keychain",
    set: (key, value) =>
      opts.failSet
        ? Effect.fail(new SecretStoreError({ key, reason: "keychain locked" }))
        : Effect.sync(() => void entries.set(key, Redacted.value(value))),
    get: (key) =>
      Effect.sync(() => Option.map(Option.fromNullishOr(entries.get(key)), Redacted.make)),
    remove: (key) => Effect.sync(() => void entries.delete(key)),
  })
  return { entries, layer }
}

const layers = (secrets: Layer.Layer<SecretStore>, checked: string[] = []) =>
  ForgeConnectionStoreLive.pipe(
    Layer.provide([
      secrets,
      BunServices.layer,
      Layer.succeed(Home, {
        root,
        socketPath: join(root, "daemon.sock"),
        pidPath: join(root, "daemon.pid"),
        logPath: join(root, "daemon.log"),
        projectsDir: join(root, "projects"),
        projectDir: (p) => join(root, "projects", p),
      }),
      Layer.succeed(DeviceGuard, {
        state: Effect.succeed("ready" as const),
        setup: () => Effect.void,
        ensureReady: Effect.void,
        allowWrite: (path) => {
          checked.push(path)
          return path.startsWith(`${root}/`)
            ? Effect.void
            : Effect.fail(new WriteOutsideAllowed({ path }))
        },
        linkProject: () => Effect.succeed(""),
        unlinkProject: () => Effect.void,
      }),
    ]),
  )

const run = <A, E>(
  secrets: Layer.Layer<SecretStore>,
  body: Effect.Effect<A, E, ForgeConnectionStore>,
  checked?: string[],
) => Effect.runPromise(body.pipe(Effect.provide(layers(secrets, checked))))

const connection: ForgeConnection = {
  provider: "gitea",
  mode: "managed",
  url: "http://127.0.0.1:3330",
  user: "agent-os",
  connectedAt: DateTime.makeUnsafe("2026-12-13T19:00:00.000Z"),
}

describe("ForgeConnectionStoreLive", () => {
  test("nothing saved: get is None, remove is a no-op", async () => {
    const { layer } = memorySecrets()
    const got = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.remove
        return yield* store.get
      }),
    )
    expect(Option.isNone(got)).toBe(true)
  })

  test("save then get returns the connection and the token", async () => {
    const { layer, entries } = memorySecrets()
    const got = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok-123") })
        return yield* store.get
      }),
    )
    if (Option.isNone(got)) throw new Error("expected a saved connection")
    expect(got.value.connection).toEqual(connection)
    expect(Redacted.value(got.value.token)).toBe("tok-123")
    expect(entries.get(tokenKey("gitea"))).toBe("tok-123")
  })

  test("forge.json is 0600, holds no token, and no temp file is left", async () => {
    const { layer } = memorySecrets()
    await run(
      layer,
      Effect.flatMap(ForgeConnectionStore, (s) =>
        s.save({ connection, token: Redacted.make("tok-123") }),
      ),
    )
    const file = join(root, FORGE_FILE)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    const text = await readFile(file, "utf8")
    expect(text).not.toContain("tok-123")
    expect(JSON.parse(text)).toMatchObject({ v: 1, connection: { url: connection.url } })
    expect(await readdir(root)).toEqual([FORGE_FILE])
  })

  test("the token goes first: if it cannot be saved, forge.json is not written", async () => {
    const { layer } = memorySecrets({ failSet: true })
    const error = await run(
      layer,
      Effect.flip(
        Effect.flatMap(ForgeConnectionStore, (s) =>
          s.save({ connection, token: Redacted.make("tok-123") }),
        ),
      ),
    )
    expect(error._tag).toBe("ForgeConnectionStoreError")
    expect(error.reason).toBe("keychain locked")
    expect(await readdir(root)).toEqual([])
  })

  test("forge.json with a missing token is an error that says what to do", async () => {
    const { layer, entries } = memorySecrets()
    const error = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok") })
        entries.clear()
        return yield* Effect.flip(store.get)
      }),
    )
    expect(error.reason).toContain("agent-os forge setup")
  })

  test("remove deletes forge.json and the token", async () => {
    const { layer, entries } = memorySecrets()
    const got = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok") })
        yield* store.remove
        return yield* store.get
      }),
    )
    expect(Option.isNone(got)).toBe(true)
    expect(entries.size).toBe(0)
    expect(await readdir(root)).toEqual([])
  })

  test("a broken forge.json is an error, not a crash", async () => {
    await writeFile(join(root, FORGE_FILE), "{ not json")
    const { layer } = memorySecrets()
    const error = await run(layer, Effect.flip(Effect.flatMap(ForgeConnectionStore, (s) => s.get)))
    expect(error._tag).toBe("ForgeConnectionStoreError")
  })

  test("every write is checked by the device guard", async () => {
    const { layer } = memorySecrets()
    const checked: string[] = []
    await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok") })
        yield* store.remove
      }),
      checked,
    )
    expect(checked).toEqual([join(root, FORGE_FILE), join(root, FORGE_FILE)])
  })
})
