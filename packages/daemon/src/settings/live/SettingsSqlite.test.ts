import { describe, expect, test } from "bun:test"
import { DEFAULT_SETTINGS } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { Settings } from "../Settings.ts"
import { SettingsSqlite } from "./SettingsSqlite.ts"

const run = <A, E>(f: (s: Settings["Service"]) => Effect.Effect<A, E, SqlClient.SqlClient>) =>
  Effect.runPromise(
    Effect.flatMap(Settings, f).pipe(
      Effect.provide(
        SettingsSqlite.pipe(
          Layer.provideMerge(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

const failure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(effect), (exit) =>
    Exit.isFailure(exit) ? exit.cause.reasons.find((r) => r._tag === "Fail")?.error : undefined,
  )

describe("SettingsSqlite", () => {
  test("no row: the defaults", async () => {
    expect(await run((s) => s.get)).toEqual(DEFAULT_SETTINGS)
  })

  test("set stores one key; get reads it back; the others keep their defaults", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        const set = yield* s.set("execution.parallel", " 4 ")
        return { set, get: yield* s.get }
      }),
    )
    expect(result.set).toEqual({ ...DEFAULT_SETTINGS, "execution.parallel": 4 })
    expect(result.get).toEqual(result.set)
  })

  test("review.merge takes plain text or JSON; a value not in the list is refused", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        const manual = yield* s.set("review.merge", "manual")
        const auto = yield* s.set("review.merge", '"auto"')
        const other = yield* failure(s.set("review.merge", "sometimes"))
        return { manual: manual["review.merge"], auto: auto["review.merge"], other }
      }),
    )
    expect(result).toMatchObject({
      manual: "manual",
      auto: "auto",
      other: { _tag: "InvalidSetting", key: "review.merge" },
    })
  })

  test("a value below the minimum, not a whole number, or not a number is refused", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        return {
          zero: yield* failure(s.set("execution.parallel", "0")),
          half: yield* failure(s.set("execution.parallel", "1.5")),
          text: yield* failure(s.set("execution.parallel", "two")),
          get: yield* s.get,
        }
      }),
    )
    expect(result.zero).toMatchObject({ _tag: "InvalidSetting", key: "execution.parallel" })
    expect(result.half).toMatchObject({ _tag: "InvalidSetting" })
    expect(result.text).toMatchObject({ _tag: "InvalidSetting" })
    expect(result.get).toEqual(DEFAULT_SETTINGS)
  })

  test("the heartbeat must be less than the lease", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        const bad = yield* failure(s.set("execution.heartbeatSeconds", "300"))
        yield* s.set("execution.leaseSeconds", "600")
        const ok = yield* s.set("execution.heartbeatSeconds", "300")
        const shorter = yield* failure(s.set("execution.leaseSeconds", "300"))
        return { bad, ok, shorter }
      }),
    )
    expect(result.bad).toMatchObject({ _tag: "InvalidSetting", key: "execution.heartbeatSeconds" })
    expect(result.ok["execution.heartbeatSeconds"]).toBe(300)
    expect(result.shorter).toMatchObject({ _tag: "InvalidSetting", key: "execution.leaseSeconds" })
  })

  test("a stored row that no longer decodes, or an unknown key, gives the default", async () => {
    const result = await run((s) =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`INSERT INTO settings (key, value) VALUES ('execution.parallel', '0'),
          ('old.key', '1')`
        return yield* s.get
      }),
    )
    expect(result).toEqual(DEFAULT_SETTINGS)
  })
})
