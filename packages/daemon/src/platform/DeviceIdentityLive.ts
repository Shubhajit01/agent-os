import { mkdir, readFile, writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import { join } from "node:path"
import { DeviceId } from "@agent-os/domain"
import { Clock, Config, Effect, Layer, Option, Schema } from "effect"
import { DeviceIdentity } from "./DeviceIdentity.ts"
import { Home } from "./Home.ts"
import { IdGenerator } from "./IdGenerator.ts"

/** The file `<Home.root>/device.json`. Version 1. `name` is absent in files made before it existed. */
const DeviceFile = Schema.Struct({
  v: Schema.Literal(1),
  deviceId: DeviceId,
  name: Schema.optionalKey(Schema.NonEmptyString),
  createdAt: Schema.DateFromString,
})

/** Turns a hostname into a short device name: "Shubhajits-MBP.local" -> "Shubhajits-MBP". */
export const nameFromHostname = (host: string) => {
  const name = host.trim().replace(/\.(local|lan|home|localdomain)$/i, "")
  return name === "" ? "device" : name
}

/** `AGENT_OS_DEVICE_NAME` when set and not blank, else the hostname. Used on first start. */
export const defaultDeviceName = Config.String("AGENT_OS_DEVICE_NAME").pipe(
  Config.option,
  Config.map((o) =>
    Option.isSome(o) && o.value.trim() !== "" ? o.value.trim() : nameFromHostname(hostname()),
  ),
)
const DeviceJson = Schema.fromJsonString(DeviceFile, { space: 2 })
const decode = Schema.decodeUnknownEffect(DeviceJson)
const encode = Schema.encodeEffect(DeviceJson)

/** device.json cannot be read, written or decoded. The daemon cannot start without it. */
export class DeviceIdentityError extends Schema.TaggedError<DeviceIdentityError>()(
  "DeviceIdentityError",
  { path: Schema.String, reason: Schema.String },
) {}

const isCode = (e: unknown, code: string) =>
  typeof e === "object" && e !== null && (e as { code?: unknown }).code === code

/** Reads device.json. `undefined` when the file does not exist. */
const read = (path: string) =>
  Effect.tryPromise({
    try: () => readFile(path, "utf8"),
    catch: (e) => e,
  }).pipe(
    Effect.catch((e) =>
      isCode(e, "ENOENT")
        ? Effect.succeed(undefined)
        : Effect.fail(new DeviceIdentityError({ path, reason: String(e) })),
    ),
  )

/** Writes device.json with mode 0600. Fails with EEXIST when the file is already there. */
const create = (root: string, path: string, text: string) =>
  Effect.tryPromise({
    try: async () => {
      await mkdir(root, { recursive: true, mode: 0o700 })
      await writeFile(path, `${text}\n`, { mode: 0o600, flag: "wx" })
    },
    catch: (e) => e,
  })

/**
 * Loads `<Home.root>/device.json`, or makes it with a new `dmn_` ID on first start.
 * The name is set once, on first start, from `AGENT_OS_DEVICE_NAME` or the hostname.
 * A file without a name (made before names existed) gets that default in memory.
 * If two daemons start at the same time, the first write wins and the other one reads it.
 */
export const DeviceIdentityLive = Layer.effect(
  DeviceIdentity,
  Effect.gen(function* () {
    const home = yield* Home
    const ids = yield* IdGenerator
    const path = join(home.root, "device.json")
    const fail = (reason: unknown) => new DeviceIdentityError({ path, reason: String(reason) })

    const fallbackName = yield* defaultDeviceName.pipe(Effect.mapError(fail))
    const load = (text: string) =>
      decode(text).pipe(
        Effect.map((file) => ({ ...file, name: file.name ?? fallbackName })),
        Effect.mapError(fail),
      )

    const existing = yield* read(path)
    if (existing !== undefined) return yield* load(existing)

    const record = {
      v: 1 as const,
      deviceId: DeviceId.make(yield* ids.make("device")),
      name: fallbackName,
      createdAt: new Date(yield* Clock.currentTimeMillis),
    }
    const text = yield* encode(record).pipe(Effect.mapError(fail))
    return yield* create(home.root, path, text).pipe(
      Effect.as(record),
      Effect.catch((e) =>
        isCode(e, "EEXIST")
          ? read(path).pipe(
              Effect.flatMap((t) => (t === undefined ? Effect.fail(fail(e)) : load(t))),
            )
          : Effect.fail(fail(e)),
      ),
    )
  }).pipe(Effect.map(({ deviceId, name, createdAt }) => ({ deviceId, name, createdAt }))),
)
