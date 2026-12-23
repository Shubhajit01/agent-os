import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, Layer, Schema } from "effect"
import { Consent, DeviceGuard } from "../DeviceGuard.ts"
import { Home } from "../Home.ts"
import { DeviceGuardLive, MARKER_FILE } from "./DeviceGuardLive.ts"

const sh = (cwd: string, ...args: Array<string>) =>
  execFileSync("git", args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  })
    .toString()
    .trim()

let base: string
let root: string
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "agent-os-guard-"))
  root = join(base, "home")
})
afterEach(() => rm(base, { recursive: true, force: true }))

const homeLayer = (dir: string) =>
  Layer.succeed(Home, {
    root: dir,
    socketPath: join(dir, "daemon.sock"),
    pidPath: join(dir, "daemon.pid"),
    logPath: join(dir, "daemon.log"),
  })

const consent = (adoptExisting = false) =>
  Schema.decodeSync(Consent)({ via: "flag", at: new Date().toISOString(), adoptExisting })

const run = <A, E>(
  use: (g: DeviceGuard["Service"]) => Effect.Effect<A, E>,
  opts: { dir?: string; env?: Record<string, string> } = {},
) =>
  Effect.runPromiseExit(
    Effect.gen(function* () {
      return yield* use(yield* DeviceGuard)
    }).pipe(
      Effect.provide(
        DeviceGuardLive.pipe(
          Layer.provide([
            homeLayer(opts.dir ?? root),
            BunServices.layer,
            ConfigProvider.layer(
              ConfigProvider.fromEnv({ env: opts.env ?? { NODE_ENV: "test", HOME: base } }),
            ),
          ]),
        ),
      ),
    ),
  )

const ok = async <A, E>(use: (g: DeviceGuard["Service"]) => Effect.Effect<A, E>) => {
  const exit = await run(use)
  if (exit._tag !== "Success") throw new Error(String(exit.cause))
  return exit.value
}

const failTag = async <A, E>(
  use: (g: DeviceGuard["Service"]) => Effect.Effect<A, E>,
  opts?: Parameters<typeof run>[1],
) => {
  const exit = await run(use, opts)
  expect(exit._tag).toBe("Failure")
  return String(exit._tag === "Failure" ? exit.cause : "")
}

describe("DeviceGuardLive", () => {
  test("a new device is missing, and start is refused before setup", async () => {
    expect(await ok((g) => g.state)).toBe("missing")
    expect(await failTag((g) => g.ensureReady)).toContain("HomeNotSetUp")
    expect(existsSync(root)).toBe(false)
  })

  test("setup makes the folder (0700) and a JSON marker (0600) with the consent", async () => {
    await ok((g) => g.setup(consent()))
    expect((await stat(root)).mode & 0o777).toBe(0o700)
    const markerPath = join(root, MARKER_FILE)
    expect((await stat(markerPath)).mode & 0o777).toBe(0o600)
    const marker = JSON.parse(await readFile(markerPath, "utf8"))
    expect(marker).toMatchObject({ v: 1, tool: "agent-os", consent: { via: "flag" } })
    expect(await ok((g) => g.state)).toBe("ready")
    await ok((g) => g.ensureReady)
  })

  test("setup again is a no-op and keeps the first marker", async () => {
    await ok((g) => g.setup(consent()))
    const first = await readFile(join(root, MARKER_FILE), "utf8")
    await ok((g) => g.setup(consent()))
    expect(await readFile(join(root, MARKER_FILE), "utf8")).toBe(first)
  })

  test("an existing empty folder counts as missing and can be set up", async () => {
    await mkdir(root)
    expect(await ok((g) => g.state)).toBe("missing")
    await ok((g) => g.setup(consent()))
    expect(await ok((g) => g.state)).toBe("ready")
  })

  test("a non-empty folder without our marker is foreign and refused", async () => {
    await mkdir(root)
    await writeFile(join(root, "notes.txt"), "user data")
    expect(await ok((g) => g.state)).toBe("foreign")
    expect(await failTag((g) => g.setup(consent(false)))).toContain("HomeNotOurs")
    expect(await failTag((g) => g.ensureReady)).toContain("HomeNotOurs")
    expect(await readFile(join(root, "notes.txt"), "utf8")).toBe("user data")
  })

  test("a foreign folder is adopted only with adoptExisting", async () => {
    await mkdir(root)
    await writeFile(join(root, "notes.txt"), "user data")
    await ok((g) => g.setup(consent(true)))
    expect(await ok((g) => g.state)).toBe("ready")
    expect(await readFile(join(root, "notes.txt"), "utf8")).toBe("user data")
  })

  test("a broken marker is not trusted", async () => {
    await mkdir(root)
    await writeFile(join(root, MARKER_FILE), "{}")
    expect(await ok((g) => g.state)).toBe("foreign")
  })

  test("under bun test, setup refuses the real $HOME/.agent-os", async () => {
    const realHome = join(base, ".agent-os")
    const tag = await failTag((g) => g.setup(consent()), {
      dir: realHome,
      env: { NODE_ENV: "test", HOME: base },
    })
    expect(tag).toContain("RealHomeInTests")
    expect(existsSync(realHome)).toBe(false)
  })

  test("outside tests, the real $HOME/.agent-os is allowed", async () => {
    const realHome = join(base, ".agent-os")
    const exit = await run((g) => g.setup(consent()), {
      dir: realHome,
      env: { NODE_ENV: "production", HOME: base },
    })
    expect(exit._tag).toBe("Success")
  })

  test("removeHome keeps the named entries and removes the rest, the marker too", async () => {
    await ok((g) => g.setup(consent()))
    await mkdir(join(root, "forge", "gitea"), { recursive: true })
    await writeFile(join(root, "forge", "gitea", "app.ini"), "x")
    await writeFile(join(root, "agent-os.sqlite"), "x")
    await mkdir(join(root, "work"))
    await ok((g) => g.removeHome(["forge"]))
    expect(existsSync(join(root, "forge", "gitea", "app.ini"))).toBe(true)
    expect(existsSync(join(root, "agent-os.sqlite"))).toBe(false)
    expect(existsSync(join(root, "work"))).toBe(false)
    expect(existsSync(join(root, MARKER_FILE))).toBe(false)
    expect(await ok((g) => g.state)).toBe("foreign")
  })

  test("removeHome removes the folder when none of the entries to keep exists", async () => {
    await ok((g) => g.setup(consent()))
    await writeFile(join(root, "agent-os.sqlite"), "x")
    await ok((g) => g.removeHome(["forge"]))
    expect(existsSync(root)).toBe(false)
  })

  test("removeHome with nothing to keep removes the folder", async () => {
    await ok((g) => g.setup(consent()))
    await writeFile(join(root, "agent-os.sqlite"), "x")
    await ok((g) => g.removeHome([]))
    expect(existsSync(root)).toBe(false)
  })

  test("removeHome refuses a folder that Agent OS did not make", async () => {
    await mkdir(root)
    await writeFile(join(root, "notes.txt"), "user data")
    expect(await failTag((g) => g.removeHome([]))).toContain("HomeNotOurs")
    expect(await readFile(join(root, "notes.txt"), "utf8")).toBe("user data")
  })

  test("allowWrite passes paths in home and refuses the rest", async () => {
    await ok((g) => g.setup(consent()))
    await ok((g) => g.allowWrite(join(root, "prj_X", "cache.sqlite")))
    await ok((g) => g.allowWrite(root))
    expect(await failTag((g) => g.allowWrite(join(base, "elsewhere.txt")))).toContain(
      "WriteOutsideAllowed",
    )
    expect(await failTag((g) => g.allowWrite(join(root, "..", "x")))).toContain(
      "WriteOutsideAllowed",
    )
    expect(await failTag((g) => g.allowWrite(`${root}-sibling/x`))).toContain("WriteOutsideAllowed")
  })

  test("allowWrite follows symlinks: a link in home that points out is refused", async () => {
    await ok((g) => g.setup(consent()))
    const outside = join(base, "outside")
    await mkdir(outside)
    await symlink(outside, join(root, "escape"))
    expect(await failTag((g) => g.allowWrite(join(root, "escape", "f.txt")))).toContain(
      "WriteOutsideAllowed",
    )
  })

  test("allowWrite refuses any path in a repo clone (Agent OS writes nothing there)", async () => {
    await ok((g) => g.setup(consent()))
    const repo = join(base, "repo")
    await mkdir(repo)
    sh(repo, "init", "-q", "-b", "main")
    expect(await failTag((g) => g.allowWrite(join(repo, ".agent-os", "project.json")))).toContain(
      "WriteOutsideAllowed",
    )
  })
})

describe("test preload", () => {
  test("bun test runs with a temp AGENT_OS_HOME", () => {
    expect(process.env.AGENT_OS_HOME).toContain("agent-os-test-home-")
  })
})
