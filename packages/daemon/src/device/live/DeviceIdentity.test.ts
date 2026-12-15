import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { IdGenerator } from "../../ids/index.ts"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { DeviceIdentity } from "../DeviceIdentity.ts"
import { makeDeviceIdentitySqlite } from "./DeviceIdentitySqlite.ts"
import {
  type DeviceNameSources,
  nameFromHostname,
  readDeviceName,
  systemDeviceNameSources,
} from "./DeviceName.ts"

const ID_A = "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPQ"
const ID_B = "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPR"

let base: string
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "agent-os-device-"))
})
afterEach(() => rm(base, { recursive: true, force: true }))

/** The state database file of the test. */
const db = () => join(base, "agent-os.sqlite")

const rowsOf = (file: string) => {
  const raw = new Database(file, { readonly: true })
  const rows = raw.query("SELECT * FROM device").all()
  raw.close()
  return rows
}

const idsLayer = (id: string) =>
  Layer.succeed(IdGenerator, {
    // biome-ignore lint/suspicious/noExplicitAny: fixed ID for any kind in tests
    make: () => Effect.succeed(id as any),
  })

const load = (file: string, id = ID_A, name = "laptop") =>
  Effect.runPromise(
    Effect.exit(
      Effect.gen(function* () {
        return yield* DeviceIdentity
      }).pipe(
        Effect.provide(
          makeDeviceIdentitySqlite(Effect.succeed(name)).pipe(
            Layer.provide([makeStateDatabaseForTests(file), idsLayer(id)]),
          ),
        ),
      ),
    ),
  )

const loadOk = async (file: string, id = ID_A, name = "laptop") => {
  const exit = await load(file, id, name)
  if (exit._tag !== "Success") throw new Error(String(exit.cause))
  return exit.value
}

/** Plain functions in tests; the real sources are Effects. */
interface PlainSources {
  readonly platform?: NodeJS.Platform
  readonly run?: (cmd: string, args: ReadonlyArray<string>) => string | undefined
  readonly readFile?: (path: string) => string | undefined
  readonly env?: (name: string) => string | undefined
}

const sources = (over: PlainSources): DeviceNameSources => ({
  platform: over.platform ?? "linux",
  run: (cmd, args) => Effect.succeed(over.run?.(cmd, args)),
  readFile: (path) => Effect.succeed(over.readFile?.(path)),
  env: (name) => Effect.succeed(over.env?.(name)),
  hostname: Effect.succeed("box.local"),
})

const nameOf = (over: PlainSources) => Effect.runSync(readDeviceName(sources(over)))

describe("readDeviceName", () => {
  test("macOS: the Computer Name from scutil", () => {
    const run = (cmd: string, args: ReadonlyArray<string>) =>
      cmd === "scutil" && args.join(" ") === "--get ComputerName"
        ? "Shubhajit's MacBook Pro"
        : undefined
    expect(nameOf({ platform: "darwin", run })).toBe("Shubhajit's MacBook Pro")
  })

  test("Linux: the pretty hostname from hostnamectl", () => {
    const run = (cmd: string) => (cmd === "hostnamectl" ? "Build Server" : undefined)
    expect(nameOf({ run })).toBe("Build Server")
  })

  test("Linux: /etc/machine-info when hostnamectl gives nothing", () => {
    const readFile = () => 'ID=x\nPRETTY_HOSTNAME="Home Lab"\n'
    expect(nameOf({ run: () => "", readFile })).toBe("Home Lab")
  })

  test("Windows: COMPUTERNAME", () => {
    const env = (n: string) => (n === "COMPUTERNAME" ? "DESKTOP-7Q2" : undefined)
    expect(nameOf({ platform: "win32", env })).toBe("DESKTOP-7Q2")
  })

  test("the real sources give a name on this machine", async () => {
    const name = await Effect.runPromise(
      Effect.flatMap(systemDeviceNameSources, readDeviceName).pipe(
        Effect.provide(BunServices.layer),
      ),
    )
    expect(name.length).toBeGreaterThan(0)
  })

  test("falls back to the hostname without a local domain", () => {
    expect(nameOf({ platform: "darwin" })).toBe("box")
    expect(nameOf({ platform: "freebsd" })).toBe("box")
  })
})

describe("nameFromHostname", () => {
  test("drops a local domain suffix and keeps the rest", () => {
    expect(nameFromHostname("Shubhajits-MBP.local")).toBe("Shubhajits-MBP")
    expect(nameFromHostname("ip-10-0-0-5.ec2.internal")).toBe("ip-10-0-0-5.ec2.internal")
    expect(nameFromHostname("box.lan")).toBe("box")
  })

  test("never gives an empty name", () => {
    expect(nameFromHostname("")).toBe("device")
    expect(nameFromHostname("  ")).toBe("device")
  })
})

describe("DeviceIdentitySqlite", () => {
  test("first start makes the device row with a dmn_ ID", async () => {
    const before = Date.now()
    const device = await loadOk(db())
    expect<string>(device.deviceId).toBe(ID_A)
    expect(device.name).toBe("laptop")
    expect(device.createdAt.getTime()).toBeGreaterThanOrEqual(before)
    expect(device.createdAt.getTime()).toBeLessThanOrEqual(Date.now())
    const rows = rowsOf(db())
    expect(rows).toEqual([
      {
        singleton: 1,
        device_id: ID_A,
        name: "laptop",
        created_at: device.createdAt.toISOString(),
      },
    ])
  })

  test("the name is read on first start and kept, even if the device is renamed later", async () => {
    expect((await loadOk(db(), ID_A, "laptop")).name).toBe("laptop")
    expect((await loadOk(db(), ID_B, "renamed")).name).toBe("laptop")
  })

  test("a second start reuses the same identity", async () => {
    const first = await loadOk(db(), ID_A)
    const second = await loadOk(db(), ID_B)
    expect(second.deviceId).toBe(first.deviceId)
    expect(second.createdAt.getTime()).toBe(first.createdAt.getTime())
  })

  test("many starts at the same time agree on one identity", async () => {
    const ids = [ID_A, ID_B, ID_A, ID_B, ID_A, ID_B]
    const all = await Promise.all(ids.map((id) => loadOk(db(), id)))
    expect(new Set(all.map((d) => d.deviceId)).size).toBe(1)
    expect(rowsOf(db())).toHaveLength(1)
  })

  test("a bad row is refused with DeviceIdentityError", async () => {
    await loadOk(db())
    const raw = new Database(db())
    raw.run("UPDATE device SET device_id = 'dmn_bad', name = ''")
    raw.close()
    const exit = await load(db(), ID_B)
    expect(exit._tag).toBe("Failure")
    expect(String(exit._tag === "Failure" && exit.cause)).toContain("DeviceIdentityError")
  })
})
