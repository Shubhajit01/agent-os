import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ConfigProvider, Effect, Layer } from "effect"
import { DeviceIdentity } from "../../src/platform/DeviceIdentity.ts"
import { DeviceIdentityLive, nameFromHostname } from "../../src/platform/DeviceIdentityLive.ts"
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
    projectDir: (p) => join(dir, p),
  })

const idsLayer = (id: string) =>
  Layer.succeed(IdGenerator, {
    eventId: Effect.die("not used"),
    // biome-ignore lint/suspicious/noExplicitAny: fixed ID for any kind in tests
    make: () => Effect.succeed(id as any),
  })

const envLayer = (name: string | null) =>
  ConfigProvider.layer(
    ConfigProvider.fromEnv({ env: name === null ? {} : { AGENT_OS_DEVICE_NAME: name } }),
  )

const load = (dir: string, id = ID_A, name: string | null = "laptop") =>
  Effect.runPromise(
    Effect.exit(
      Effect.gen(function* () {
        return yield* DeviceIdentity
      }).pipe(
        Effect.provide(
          DeviceIdentityLive.pipe(Layer.provide([homeLayer(dir), idsLayer(id), envLayer(name)])),
        ),
      ),
    ),
  )

const loadOk = async (dir: string, id = ID_A, name: string | null = "laptop") => {
  const exit = await load(dir, id, name)
  if (exit._tag !== "Success") throw new Error(String(exit.cause))
  return exit.value
}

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

  test("the name is set on first start and kept, even if AGENT_OS_DEVICE_NAME changes", async () => {
    expect((await loadOk(root, ID_A, "laptop")).name).toBe("laptop")
    expect((await loadOk(root, ID_B, "other")).name).toBe("laptop")
  })

  test("without AGENT_OS_DEVICE_NAME the name comes from the hostname", async () => {
    const device = await loadOk(root, ID_A, null)
    expect(device.name).toBe(nameFromHostname((await import("node:os")).hostname()))
    expect(device.name.length).toBeGreaterThan(0)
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
