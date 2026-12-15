import { DeviceId } from "@agent-os/domain"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { IdGenerator } from "../../ids/index.ts"
import { row, singleton } from "../../sql/index.ts"
import { DeviceIdentity } from "../DeviceIdentity.ts"
import { readDeviceName, systemDeviceNameSources } from "./DeviceName.ts"

/** The `device` table: one row, this device. */
export const DeviceRow = row({
  ...singleton,
  deviceId: DeviceId,
  name: Schema.NonEmptyString,
  createdAt: Schema.DateFromString,
})

/** The device row cannot be read or written. The daemon cannot start without it. */
export class DeviceIdentityError extends Schema.TaggedError<DeviceIdentityError>()(
  "DeviceIdentityError",
  { reason: Schema.String },
) {}

/**
 * Loads the `device` row of the state database, or makes it with a new `dmn_` ID and the
 * device's name on first start (see `readDeviceName`). If two daemons start at the same time,
 * the first insert wins (`INSERT OR IGNORE` on the one-row key) and both read that row.
 * Needs `SqlClient` (`StateDatabaseSqlite`) and `IdGenerator`.
 */
export const makeDeviceIdentitySqlite = <R>(deviceName: Effect.Effect<string, never, R>) =>
  Layer.effect(
    DeviceIdentity,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const ids = yield* IdGenerator
      const read = SqlSchema.findOneOption({
        Request: Schema.Void,
        Result: DeviceRow,
        execute: () => sql`SELECT * FROM device`,
      })
      const insert = SqlSchema.void({
        Request: DeviceRow,
        execute: (r) => sql`INSERT OR IGNORE INTO device ${sql.insert(r)}`,
      })
      const existing = yield* read(undefined)
      if (existing._tag === "Some") return existing.value
      yield* insert({
        singleton: 1,
        deviceId: DeviceId.make(yield* ids.make("device")),
        name: yield* deviceName,
        createdAt: new Date(yield* Clock.currentTimeMillis),
      })
      const made = yield* read(undefined)
      if (made._tag === "None") return yield* Effect.fail("the device row is missing after insert")
      return made.value
    }).pipe(
      Effect.map(({ deviceId, name, createdAt }) => ({ deviceId, name, createdAt })),
      Effect.mapError((e) => new DeviceIdentityError({ reason: String(e) })),
    ),
  )

export const DeviceIdentitySqlite = makeDeviceIdentitySqlite(
  Effect.flatMap(systemDeviceNameSources, readDeviceName),
)
