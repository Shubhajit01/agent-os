import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Option, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { DeviceGuard, Home, WriteOutsideAllowed } from "../../device/index.ts"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { SecretKey, SecretStore } from "../SecretStore.ts"
import type { KeychainApi } from "./SecretStoreKeychain.ts"
import { makeSecretBackendChoice } from "./SecretStoreLive.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-secret-choice-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

/** The state database of the test: one file, so the consent outlives each run. */
const db = () => join(root, "agent-os.sqlite")

const env = () =>
  Layer.mergeAll(
    BunServices.layer,
    makeStateDatabaseForTests(db()),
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
        path.startsWith(`${root}/`) ? Effect.void : Effect.fail(new WriteOutsideAllowed({ path })),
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
    expect((await readdir(root)).filter((n) => !n.startsWith("agent-os.sqlite"))).toEqual([])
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

  test("allowFiles writes the consent row, and state reads it back", async () => {
    const choice = makeSecretBackendChoice(noKeychain)
    const state = await run(
      Effect.gen(function* () {
        const before = yield* choice.state
        const given = yield* consent
        yield* choice.allowFiles(given)
        const rows = yield* Effect.flatMap(
          SqlClient.SqlClient,
          (sql) => sql`SELECT * FROM file_secrets_consent`,
        )
        return { before, after: yield* choice.state, given, rows }
      }).pipe(Effect.provide(env())),
    )
    expect(state.before).toEqual({ keychain: false, fileConsent: Option.none() })
    expect(state.after).toEqual({ keychain: false, fileConsent: Option.some(state.given) })
    expect(state.rows).toEqual([
      { singleton: 1, via: "flag", at: DateTime.formatIso(state.given.at) },
    ])
  })

  test("a broken consent row counts as no consent", async () => {
    const choice = makeSecretBackendChoice(noKeychain)
    const state = await run(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`INSERT INTO file_secrets_consent VALUES (1, 'carrier pigeon', 'x')`
        return yield* choice.state
      }).pipe(Effect.provide(env())),
    )
    expect(Option.isNone(state.fileConsent)).toBe(true)
  })
})
