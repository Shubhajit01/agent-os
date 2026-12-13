import { describe, expect, test } from "bun:test"
import { Effect, Layer, Option, Redacted } from "effect"
import fc from "fast-check"
import { Home } from "../../src/platform/Home.ts"
import { SecretKey, SecretStore } from "../../src/platform/SecretStore.ts"
import {
  type KeychainApi,
  keychainService,
  makeSecretStoreKeychain,
} from "../../src/platform/SecretStoreKeychain.ts"

const root = "/tmp/agent-os-test-home"
const TestHome = Layer.succeed(Home, {
  root,
  socketPath: `${root}/daemon.sock`,
  pidPath: `${root}/daemon.pid`,
  logPath: `${root}/daemon.log`,
  projectsDir: `${root}/projects`,
  projectDir: (p) => `${root}/projects/${p}`,
})

/** An OS secret manager in memory. Same rules as Bun.secrets: an empty value deletes. */
const memoryKeychain = () => {
  const entries = new Map<string, string>()
  const id = (e: { service: string; name: string }) => `${e.service}\u0000${e.name}`
  const api: KeychainApi = {
    get: async (e) => entries.get(id(e)) ?? null,
    set: async (e) => {
      if (e.value === "") entries.delete(id(e))
      else entries.set(id(e), e.value)
    },
    delete: async (e) => entries.delete(id(e)),
  }
  return { api, entries }
}

const failingKeychain: KeychainApi = {
  get: () => Promise.reject(new Error("libsecret not available")),
  set: () => Promise.reject(new Error("libsecret not available")),
  delete: () => Promise.reject(new Error("libsecret not available")),
}

const run = <A, E>(api: KeychainApi, body: Effect.Effect<A, E, SecretStore>) =>
  Effect.runPromise(
    body.pipe(Effect.provide(makeSecretStoreKeychain(api).pipe(Layer.provide(TestHome)))),
  )

const key = SecretKey.make("forge/gitea")

describe("SecretStoreKeychain", () => {
  test("set, get, replace and remove", async () => {
    const { api } = memoryKeychain()
    const seen = await run(
      api,
      Effect.gen(function* () {
        const store = yield* SecretStore
        const before = yield* store.get(key)
        yield* store.set(key, Redacted.make("one"))
        yield* store.set(key, Redacted.make("two"))
        const after = yield* store.get(key)
        yield* store.remove(key)
        yield* store.remove(key) // no-op the second time
        const gone = yield* store.get(key)
        return { before, after: Option.map(after, Redacted.value), gone, backend: store.backend }
      }),
    )
    expect(seen).toEqual({
      before: Option.none(),
      after: Option.some("two"),
      gone: Option.none(),
      backend: "keychain",
    })
  })

  test("entries use the service of this home, and the key as the name", async () => {
    const { api, entries } = memoryKeychain()
    await run(
      api,
      Effect.flatMap(SecretStore, (s) => s.set(key, Redacted.make("t"))),
    )
    expect([...entries.keys()]).toEqual([`${keychainService(root)}\u0000forge/gitea`])
  })

  test("an empty value is refused, so it can never delete the entry", async () => {
    const { api, entries } = memoryKeychain()
    const error = await run(
      api,
      Effect.gen(function* () {
        const store = yield* SecretStore
        yield* store.set(key, Redacted.make("keep"))
        return yield* Effect.flip(store.set(key, Redacted.make("")))
      }),
    )
    expect(error._tag).toBe("SecretStoreError")
    expect(entries.size).toBe(1)
  })

  test("an OS failure is a SecretStoreError with the reason and never the value", async () => {
    const error = await run(
      failingKeychain,
      Effect.flip(Effect.flatMap(SecretStore, (s) => s.set(key, Redacted.make("s3cret-value")))),
    )
    expect(error).toMatchObject({ _tag: "SecretStoreError", key: "forge/gitea" })
    expect(error.reason).toContain("libsecret")
    expect(JSON.stringify(error)).not.toContain("s3cret-value")
    expect(String(error)).not.toContain("s3cret-value")
  })

  test("get returns what set stored, for any non-empty value (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1 }), async (value) => {
        const { api } = memoryKeychain()
        const got = await run(
          api,
          Effect.gen(function* () {
            const store = yield* SecretStore
            yield* store.set(key, Redacted.make(value))
            return yield* store.get(key)
          }),
        )
        return Option.isSome(got) && Redacted.value(got.value) === value
      }),
    )
  })
})

/** The real OS secret manager. Skips where none answers (CI Linux without libsecret). */
const realAvailable = await Bun.secrets
  .get({ service: "agent-os-probe", name: "probe" })
  .then(() => true)
  .catch(() => false)

describe.skipIf(!realAvailable)("SecretStoreKeychain on the real OS secret manager", () => {
  test("round trip, then remove", async () => {
    const { SecretStoreKeychain } = await import("../../src/platform/SecretStoreKeychain.ts")
    const testKey = SecretKey.make(`test/${Date.now()}`)
    const got = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* SecretStore
        yield* store.set(testKey, Redacted.make("v"))
        const value = yield* store.get(testKey)
        yield* store.remove(testKey)
        return Option.map(value, Redacted.value)
      }).pipe(Effect.provide(SecretStoreKeychain.pipe(Layer.provide(TestHome)))),
    )
    expect(got).toEqual(Option.some("v"))
  })
})
