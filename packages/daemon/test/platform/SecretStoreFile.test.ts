import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readdir, readFile, rm, stat, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer, Option, Redacted } from "effect"
import fc from "fast-check"
import { DeviceGuard, WriteOutsideAllowed } from "../../src/platform/DeviceGuard.ts"
import { Home } from "../../src/platform/Home.ts"
import { SecretKey, SecretStore } from "../../src/platform/SecretStore.ts"
import { SECRETS_DIR, SecretStoreFile } from "../../src/platform/SecretStoreFile.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-secrets-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const homeLayer = () =>
  Layer.succeed(Home, {
    root,
    socketPath: join(root, "daemon.sock"),
    pidPath: join(root, "daemon.pid"),
    logPath: join(root, "daemon.log"),
    projectsDir: join(root, "projects"),
    projectDir: (p) => join(root, "projects", p),
  })

/** A guard that allows the home folder only, and records each checked path. */
const guardLayer = (checked: string[] = []) =>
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
  })

const run = <A, E>(body: Effect.Effect<A, E, SecretStore>, checked: string[] = []) =>
  Effect.runPromise(
    body.pipe(
      Effect.provide(
        SecretStoreFile.pipe(Layer.provide([homeLayer(), guardLayer(checked), BunServices.layer])),
      ),
    ),
  )

const key = SecretKey.make("forge/gitea")
const fileOf = () => join(root, SECRETS_DIR, "forge", "gitea")

describe("SecretStoreFile", () => {
  test("set, get, replace and remove", async () => {
    const seen = await run(
      Effect.gen(function* () {
        const store = yield* SecretStore
        const before = yield* store.get(key)
        yield* store.set(key, Redacted.make("one"))
        yield* store.set(key, Redacted.make("two"))
        const after = yield* store.get(key)
        yield* store.remove(key)
        yield* store.remove(key)
        return { before, after: Option.map(after, Redacted.value), gone: yield* store.get(key) }
      }),
    )
    expect(seen).toEqual({ before: Option.none(), after: Option.some("two"), gone: Option.none() })
  })

  test("the file is 0600, its folders 0700, and no temp file is left", async () => {
    await run(Effect.flatMap(SecretStore, (s) => s.set(key, Redacted.make("t"))))
    expect((await stat(fileOf())).mode & 0o777).toBe(0o600)
    expect((await stat(join(root, SECRETS_DIR))).mode & 0o777).toBe(0o700)
    expect((await stat(join(root, SECRETS_DIR, "forge"))).mode & 0o777).toBe(0o700)
    expect(await readdir(join(root, SECRETS_DIR, "forge"))).toEqual(["gitea"])
    expect(await readFile(fileOf(), "utf8")).toBe("t")
  })

  test("every write is checked by the device guard first", async () => {
    const checked: string[] = []
    await run(
      Effect.gen(function* () {
        const store = yield* SecretStore
        yield* store.set(key, Redacted.make("t"))
        yield* store.remove(key)
      }),
      checked,
    )
    expect(checked).toEqual([fileOf(), fileOf()])
  })

  test("a write the guard refuses fails and writes nothing", async () => {
    // The secrets folder is a link to a place outside home: the guard sees the real target.
    const outside = await mkdtemp(join(tmpdir(), "agent-os-outside-"))
    await symlink(outside, join(root, SECRETS_DIR))
    const refusing = Layer.succeed(DeviceGuard, {
      state: Effect.succeed("ready" as const),
      setup: () => Effect.void,
      ensureReady: Effect.void,
      allowWrite: (path) => Effect.fail(new WriteOutsideAllowed({ path })),
      linkProject: () => Effect.succeed(""),
      unlinkProject: () => Effect.void,
    })
    const error = await Effect.runPromise(
      Effect.flip(Effect.flatMap(SecretStore, (s) => s.set(key, Redacted.make("s3cret")))).pipe(
        Effect.provide(
          SecretStoreFile.pipe(Layer.provide([homeLayer(), refusing, BunServices.layer])),
        ),
      ),
    )
    expect(error._tag).toBe("SecretStoreError")
    expect(String(error)).not.toContain("s3cret")
    expect(await readdir(outside)).toEqual([])
    await rm(outside, { recursive: true, force: true })
  })

  test("an empty value is refused", async () => {
    const error = await run(
      Effect.flip(Effect.flatMap(SecretStore, (s) => s.set(key, Redacted.make("")))),
    )
    expect(error.reason).toBe("the value is empty")
  })

  test("backend is file", async () => {
    expect(await run(Effect.map(SecretStore, (s) => s.backend))).toBe("file")
  })

  test("get returns what set stored, for any non-empty value (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1 }), async (value) => {
        const got = await run(
          Effect.gen(function* () {
            const store = yield* SecretStore
            yield* store.set(key, Redacted.make(value))
            return yield* store.get(key)
          }),
        )
        return Option.isSome(got) && Redacted.value(got.value) === value
      }),
      { numRuns: 50 },
    )
  })
})
