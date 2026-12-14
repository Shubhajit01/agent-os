import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { DeviceIdentity } from "../../src/platform/DeviceIdentity.ts"
import { makeDeviceIdentityLive } from "../../src/platform/DeviceIdentityLive.ts"
import {
  type DeviceNameSources,
  nameFromHostname,
  readDeviceName,
  systemDeviceNameSources,
} from "../../src/platform/DeviceName.ts"
import { Home } from "../../src/platform/Home.ts"
import { IdGenerator } from "../../src/platform/IdGenerator.ts"

const ID_A = "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPQ"
const ID_B = "dmn_01JDQ8X7K3M9ABCDEFGHJKMNPR"

let base: string
let root: string
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "agent-os-device-"))
  root = join(base, "home")
})
afterEach(() => rm(base, { recursive: true, force: true }))

const homeLayer = (dir: string) =>
  Layer.succeed(Home, {
    root: dir,
    socketPath: join(dir, "daemon.sock"),
    pidPath: join(dir, "daemon.pid"),
    logPath: join(dir, "daemon.log"),
    projectsDir: join(dir, "projects"),
    projectDir: (p) => join(dir, "projects", p),
  })

const idsLayer = (id: string) =>
  Layer.succeed(IdGenerator, {
    eventId: Effect.die("not used"),
    // biome-ignore lint/suspicious/noExplicitAny: fixed ID for any kind in tests
    make: () => Effect.succeed(id as any),
  })

const load = (dir: string, id = ID_A, name = "laptop") =>
  Effect.runPromise(
    Effect.exit(
      Effect.gen(function* () {
        return yield* DeviceIdentity
      }).pipe(
        Effect.provide(
          makeDeviceIdentityLive(Effect.succeed(name)).pipe(
            Layer.provide([homeLayer(dir), idsLayer(id), BunServices.layer]),
          ),
        ),
      ),
    ),
  )

const loadOk = async (dir: string, id = ID_A, name = "laptop") => {
  const exit = await load(dir, id, name)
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

describe("DeviceIdentityLive", () => {
  test("first start makes device.json with mode 0600 and a dmn_ ID", async () => {
    const before = Date.now()
    const device = await loadOk(root)
    expect<string>(device.deviceId).toBe(ID_A)
    expect(device.createdAt.getTime()).toBeGreaterThanOrEqual(before)
    expect(device.createdAt.getTime()).toBeLessThanOrEqual(Date.now())

    const path = join(root, "device.json")
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
      v: 1,
      deviceId: ID_A,
      name: "laptop",
      createdAt: device.createdAt.toISOString(),
    })
  })

  test("the name is read on first start and kept, even if the device is renamed later", async () => {
    expect((await loadOk(root, ID_A, "laptop")).name).toBe("laptop")
    expect((await loadOk(root, ID_B, "renamed")).name).toBe("laptop")
  })

  test("a file made before names existed gets the default name in memory", async () => {
    await loadOk(root)
    const path = join(root, "device.json")
    const { name: _, ...old } = JSON.parse(await readFile(path, "utf8"))
    await writeFile(path, JSON.stringify(old))
    const device = await loadOk(root, ID_B, "desk")
    expect<string>(device.deviceId).toBe(ID_A)
    expect(device.name).toBe("desk")
  })

  test("an empty name in device.json is refused", async () => {
    await loadOk(root)
    const path = join(root, "device.json")
    const file = JSON.parse(await readFile(path, "utf8"))
    await writeFile(path, JSON.stringify({ ...file, name: "" }))
    expect((await load(root))._tag).toBe("Failure")
  })

  test("a second start reuses the same identity", async () => {
    const first = await loadOk(root, ID_A)
    const second = await loadOk(root, ID_B)
    expect(second.deviceId).toBe(first.deviceId)
    expect(second.createdAt.getTime()).toBe(first.createdAt.getTime())
  })

  test("two starts at the same time agree on one identity", async () => {
    const [a, b] = await Promise.all([loadOk(root, ID_A), loadOk(root, ID_B)])
    expect(a.deviceId).toBe(b.deviceId)
  })

  test("many starts at the same time never read a half-written file, and leave no temp file", async () => {
    // Before the fix, a start could read device.json while another start was writing it.
    for (let round = 0; round < 25; round++) {
      const dir = join(base, `race-${round}`)
      const ids = [ID_A, ID_B, ID_A, ID_B, ID_A, ID_B, ID_A, ID_B]
      const all = await Promise.all(ids.map((id) => loadOk(dir, id)))
      expect(new Set(all.map((d) => d.deviceId)).size).toBe(1)
      expect(await readdir(dir)).toEqual(["device.json"])
    }
  })

  test("a corrupt device.json fails with DeviceIdentityError and is not replaced", async () => {
    await loadOk(root)
    const path = join(root, "device.json")
    await writeFile(path, "{ not json")
    const exit = await load(root, ID_B)
    expect(exit._tag).toBe("Failure")
    expect(String(exit._tag === "Failure" && exit.cause)).toContain("DeviceIdentityError")
    expect(await readFile(path, "utf8")).toBe("{ not json")
  })

  test("a bad device ID in device.json is refused", async () => {
    await loadOk(root)
    const path = join(root, "device.json")
    await writeFile(path, JSON.stringify({ v: 1, deviceId: "dmn_bad", createdAt: "x" }))
    expect((await load(root))._tag).toBe("Failure")
  })

  test("an unreadable home fails with DeviceIdentityError", async () => {
    if (process.getuid?.() === 0) return // root reads any file
    await loadOk(root)
    await chmod(join(root, "device.json"), 0o000)
    expect((await load(root))._tag).toBe("Failure")
  })
})
