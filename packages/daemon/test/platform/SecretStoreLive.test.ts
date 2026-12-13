import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Option, Redacted } from "effect"
import { DeviceGuard, WriteOutsideAllowed } from "../../src/platform/DeviceGuard.ts"
import { Home } from "../../src/platform/Home.ts"
import { SecretKey, SecretStore } from "../../src/platform/SecretStore.ts"
import type { KeychainApi } from "../../src/platform/SecretStoreKeychain.ts"
import { makeSecretBackendChoice, SECRET_BACKEND_FILE } from "../../src/platform/SecretStoreLive.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-secret-choice-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const env = () =>
  Layer.mergeAll(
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
      allowWrite: (path) =>
        path.startsWith(`${root}/`) ? Effect.void : Effect.fail(new WriteOutsideAllowed({ path })),
      linkProject: () => Effect.succeed(""),
      unlinkProject: () => Effect.void,
    }),
  )

const memoryKeychain = (): KeychainApi => {
  const entries = new Map<string, string>()
  return {
    get: async (e) => entries.get(`${e.service}/${e.name}`) ?? null,
    set: async (e) => void entries.set(`${e.service}/${e.name}`, e.value),
    delete: async (e) => entries.delete(`${e.service}/${e.name}`),
  }
}
const noKeychain: KeychainApi = {
  get: () => Promise.reject(new Error("libsecret not available")),
  set: () => Promise.reject(new Error("libsecret not available")),
  delete: () => Promise.reject(new Error("libsecret not available")),
}

const run = <A, E>(effect: Effect.Effect<A, E, never>) => Effect.runPromise(effect)
const consent = Effect.map(DateTime.now, (at) => ({ via: "flag" as const, at }))

describe("SecretStoreLive (backend choice)", () => {
  test("the OS secret manager answers: keychain, no consent needed", async () => {
    const choice = makeSecretBackendChoice(memoryKeychain())
    const backend = await run(
      Effect.map(SecretStore, (s) => s.backend).pipe(
        Effect.provide(choice.layer.pipe(Layer.provide(env()))),
      ),
    )
    expect(backend).toBe("keychain")
  })

  test("no OS secret manager and no consent: SecretStoreUnavailable, nothing written", async () => {
    const choice = makeSecretBackendChoice(noKeychain)
    const error = await run(
      Effect.flip(
        Effect.map(SecretStore, (s) => s.backend).pipe(
          Effect.provide(choice.layer.pipe(Layer.provide(env()))),
        ),
      ),
    )
    expect(error._tag).toBe("SecretStoreUnavailable")
    expect(error.reason).toContain("agent-os setup --file-secrets")
    expect(await readdir(root)).toEqual([])
  })

  test("no OS secret manager, user agreed: the file store, and it works", async () => {
    const choice = makeSecretBackendChoice(noKeychain)
    const got = await run(
      Effect.gen(function* () {
        yield* choice.allowFiles(yield* consent)
        return yield* Effect.gen(function* () {
          const store = yield* SecretStore
          yield* store.set(SecretKey.make("forge/gitea"), Redacted.make("t"))
          return { backend: store.backend, value: yield* store.get(SecretKey.make("forge/gitea")) }
        }).pipe(Effect.provide(choice.layer.pipe(Layer.provide(env()))))
      }).pipe(Effect.provide(env())),
    )
    expect(got.backend).toBe("file")
    expect(Option.map(got.value, Redacted.value)).toEqual(Option.some("t"))
  })

  test("the keychain wins even when file consent exists", async () => {
    const choice = makeSecretBackendChoice(memoryKeychain())
    const backend = await run(
      Effect.gen(function* () {
        yield* choice.allowFiles(yield* consent)
        return yield* Effect.map(SecretStore, (s) => s.backend).pipe(
          Effect.provide(choice.layer.pipe(Layer.provide(env()))),
        )
      }).pipe(Effect.provide(env())),
    )
    expect(backend).toBe("keychain")
  })

  test("allowFiles writes a 0600 file with the consent, and state reads it back", async () => {
    const choice = makeSecretBackendChoice(noKeychain)
    const state = await run(
      Effect.gen(function* () {
        const before = yield* choice.state
        yield* choice.allowFiles(yield* consent)
        return { before, after: yield* choice.state }
      }).pipe(Effect.provide(env())),
    )
    expect(state.before).toEqual({ keychain: false, fileConsent: Option.none() })
    expect(state.after.keychain).toBe(false)
    expect(Option.isSome(state.after.fileConsent)).toBe(true)
    const file = join(root, SECRET_BACKEND_FILE)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ v: 1, backend: "file" })
    expect(await readdir(root)).toEqual([SECRET_BACKEND_FILE])
  })

  test("a broken consent file counts as no consent", async () => {
    await writeFile(join(root, SECRET_BACKEND_FILE), "{ broken")
    const choice = makeSecretBackendChoice(noKeychain)
    const state = await run(choice.state.pipe(Effect.provide(env())))
    expect(Option.isNone(state.fileConsent)).toBe(true)
  })
})
