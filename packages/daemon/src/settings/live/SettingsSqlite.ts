import { DEFAULT_SETTINGS, DeviceSettings, InvalidSetting, SettingKey } from "@agent-os/domain"
import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { row } from "../../sql/index.ts"
import { stateError } from "../../state/index.ts"
import { Settings } from "../Settings.ts"

/** The `settings` table: one row per key that the user set; `value` is JSON. */
export const SettingRow = row({ key: SettingKey, value: Schema.String })

/** The text from the command line as JSON (`3` is a number), or as plain text if it is not JSON. */
const jsonOrPlainText = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** A value as text with the key's own schema; `auto` needs no quotes. */
export const decodeSettingValue = (key: SettingKey, raw: string) =>
  Schema.decodeUnknownEffect(DeviceSettings.fields[key])(jsonOrPlainText(raw.trim())).pipe(
    Effect.mapError((e) => new InvalidSetting({ key, reason: e.message })),
  )

/** Rules across keys, after each key has passed its own schema. */
const crossCheck = (s: DeviceSettings): string | undefined =>
  s["execution.heartbeatSeconds"] < s["execution.leaseSeconds"]
    ? undefined
    : `execution.heartbeatSeconds (${s["execution.heartbeatSeconds"]}) must be less than execution.leaseSeconds (${s["execution.leaseSeconds"]})`

/**
 * `Settings` on the `settings` table of the state database. `get` starts from
 * `DEFAULT_SETTINGS` and takes each stored row that still decodes (a row that a newer schema
 * refuses gives the default, so an old file never stops the daemon). `set` reads, checks and
 * writes in one transaction. Needs `SqlClient` (`StateDatabaseSqlite`).
 */
export const SettingsSqlite = Layer.effect(
  Settings,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    const rows = SqlSchema.findAll({
      Request: Schema.Void,
      Result: Schema.Struct({ key: Schema.String, value: Schema.String }),
      execute: () => sql`SELECT key, value FROM settings ORDER BY key`,
    })
    const upsert = SqlSchema.void({
      Request: SettingRow,
      execute: (r) =>
        sql`INSERT INTO settings ${sql.insert(r)}
          ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    })

    const read = Effect.gen(function* () {
      let out: DeviceSettings = DEFAULT_SETTINGS
      for (const r of yield* rows(undefined)) {
        if (!Schema.is(SettingKey)(r.key)) continue
        const value = yield* Effect.option(decodeSettingValue(r.key, r.value))
        if (value._tag === "Some") out = { ...out, [r.key]: value.value }
      }
      return crossCheck(out) === undefined ? out : DEFAULT_SETTINGS
    })

    return Settings.of({
      get: read.pipe(Effect.mapError(stateError)),

      set: (key, raw) =>
        Effect.gen(function* () {
          const value = yield* decodeSettingValue(key, raw)
          const next: DeviceSettings = { ...(yield* read), [key]: value }
          const problem = crossCheck(next)
          if (problem !== undefined) return yield* new InvalidSetting({ key, reason: problem })
          yield* upsert({ key, value: JSON.stringify(value) })
          return next
        }).pipe(
          sql.withTransaction,
          Effect.mapError((e) => (e instanceof InvalidSetting ? e : stateError(e))),
        ),
    })
  }),
)
