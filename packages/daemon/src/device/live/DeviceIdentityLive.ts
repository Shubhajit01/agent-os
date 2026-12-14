import { DeviceId } from "@agent-os/domain"
import { Clock, Effect, FileSystem, Layer, Path, Random, Schema } from "effect"
import { IdGenerator } from "../../ids/index.ts"
import { DeviceIdentity } from "../DeviceIdentity.ts"
import { Home } from "../Home.ts"
import { readDeviceName, systemDeviceNameSources } from "./DeviceName.ts"

/** The file `<Home.root>/device.json`. Version 1. `name` is absent in files made before it existed. */
const DeviceFile = Schema.Struct({
  v: Schema.Literal(1),
  deviceId: DeviceId,
  name: Schema.optionalKey(Schema.NonEmptyString),
  createdAt: Schema.DateFromString,
})

const DeviceJson = Schema.fromJsonString(DeviceFile, { space: 2 })
const decode = Schema.decodeUnknownEffect(DeviceJson)
const encode = Schema.encodeEffect(DeviceJson)

/** device.json cannot be read, written or decoded. The daemon cannot start without it. */
export class DeviceIdentityError extends Schema.TaggedError<DeviceIdentityError>()(
  "DeviceIdentityError",
  { path: Schema.String, reason: Schema.String },
) {}

/**
 * Loads `<Home.root>/device.json`, or makes it with a new `dmn_` ID on first start.
 * The name is read from the device once, on first start (see `readDeviceName`).
 * A file without a name (made before names existed) gets that default in memory.
 * If two daemons start at the same time, the first write wins and the other one reads it.
 */
export const makeDeviceIdentityLive = <R>(deviceName: Effect.Effect<string, never, R>) =>
  Layer.effect(
    DeviceIdentity,
    Effect.gen(function* () {
      const home = yield* Home
      const ids = yield* IdGenerator
      const fs = yield* FileSystem.FileSystem
      const path = (yield* Path.Path).join(home.root, "device.json")
      const fail = (reason: unknown) => new DeviceIdentityError({ path, reason: String(reason) })

      /** Reads device.json. `undefined` when the file does not exist. */
      const read = fs
        .readFileString(path)
        .pipe(
          Effect.catchTag("PlatformError", (e) =>
            e.reason._tag === "NotFound" ? Effect.succeed(undefined) : Effect.fail(fail(e)),
          ),
        )

      /**
       * Makes device.json with its full content, or fails with AlreadyExists when it is there.
       * The text goes to a temp file (0600) first, then a hard link names it device.json:
       * `link` fails when the target exists, and a reader never sees a half-written file
       * (a plain `wx` write did allow that, so a second daemon could read an empty file).
       */
      const create = (text: string) =>
        Effect.gen(function* () {
          const temp = `${path}.tmp-${(yield* Random.nextInt).toString(36)}`
          // biome-ignore lint/plugin/fs-write-via-guard: runs only after guard.ensureReady (PlatformLive)
          yield* fs.makeDirectory(home.root, { recursive: true, mode: 0o700 })
          // biome-ignore lint/plugin/fs-write-via-guard: runs only after guard.ensureReady (PlatformLive)
          yield* fs.writeFileString(temp, `${text}\n`, { flag: "wx", mode: 0o600 })
          // biome-ignore lint/plugin/fs-write-via-guard: runs only after guard.ensureReady (PlatformLive)
          const linked = fs.link(temp, path)
          // biome-ignore lint/plugin/fs-write-via-guard: removes our own temp file, linked or not
          const cleanup = Effect.ignore(fs.remove(temp))
          yield* linked.pipe(Effect.ensuring(cleanup))
        })

      const fallbackName = yield* deviceName
      const load = (text: string) =>
        decode(text).pipe(
          Effect.map((file) => ({ ...file, name: file.name ?? fallbackName })),
          Effect.mapError(fail),
        )

      const existing = yield* read
      if (existing !== undefined) return yield* load(existing)

      const record = {
        v: 1 as const,
        deviceId: DeviceId.make(yield* ids.make("device")),
        name: fallbackName,
        createdAt: new Date(yield* Clock.currentTimeMillis),
      }
      const text = yield* encode(record).pipe(Effect.mapError(fail))
      return yield* create(text).pipe(
        Effect.as(record),
        Effect.catchTag("PlatformError", (e) =>
          e.reason._tag === "AlreadyExists"
            ? read.pipe(Effect.flatMap((t) => (t === undefined ? Effect.fail(fail(e)) : load(t))))
            : Effect.fail(fail(e)),
        ),
      )
    }).pipe(Effect.map(({ deviceId, name, createdAt }) => ({ deviceId, name, createdAt }))),
  )

export const DeviceIdentityLive = makeDeviceIdentityLive(
  Effect.flatMap(systemDeviceNameSources, readDeviceName),
)
