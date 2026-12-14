import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, readlink, rm, stat, symlink, writeFile } from "node:fs/promises"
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
    projectsDir: join(dir, "projects"),
    projectDir: (p) => join(dir, "projects", p),
  })

const consent = (adoptExisting = false) =>
  Schema.decodeUnknownSync(Consent)({ via: "flag", at: new Date().toISOString(), adoptExisting })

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
    await expect(stat(root)).rejects.toThrow()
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
    await expect(stat(realHome)).rejects.toThrow()
  })

  test("outside tests, the real $HOME/.agent-os is allowed", async () => {
    const realHome = join(base, ".agent-os")
    const exit = await run((g) => g.setup(consent()), {
      dir: realHome,
      env: { NODE_ENV: "production", HOME: base },
    })
    expect(exit._tag).toBe("Success")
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

  test("linkProject makes <repo>/.agent-os, excludes it from git, and links it in projects/", async () => {
    await ok((g) => g.setup(consent()))
    const repo = join(base, "repo")
    await mkdir(repo, { recursive: true })
    sh(repo, "init", "-q", "-b", "main")
    await mkdir(join(repo, ".git", "info"), { recursive: true })
    await writeFile(join(repo, ".git", "info", "exclude"), "# git ls-files --others\n*.log")
    const dir = await ok((g) => g.linkProject({ project: "prj_A", repo }))
    expect(dir).toBe(join(repo, ".agent-os"))
    expect((await stat(dir)).mode & 0o777).toBe(0o700)
    expect(await readlink(join(root, "projects", "prj_A"))).toBe(dir)
    expect(await readFile(join(repo, ".git", "info", "exclude"), "utf8")).toBe(
      "# git ls-files --others\n*.log\n/.agent-os/\n",
    )
    await expect(stat(join(repo, ".gitignore"))).rejects.toThrow()
  })

  test("linkProject again for the same repo changes nothing", async () => {
    await ok((g) => g.setup(consent()))
    const repo = join(base, "repo")
    await mkdir(repo, { recursive: true })
    sh(repo, "init", "-q", "-b", "main")
    await ok((g) => g.linkProject({ project: "prj_A", repo }))
    await ok((g) => g.linkProject({ project: "prj_A", repo }))
    const exclude = (await readFile(join(repo, ".git", "info", "exclude"), "utf8")).split("\n")
    expect(exclude.filter((l) => l === "/.agent-os/")).toHaveLength(1)
  })

  test("linkProject excludes .agent-os in a linked worktree, where .git is a file", async () => {
    await ok((g) => g.setup(consent()))
    const main = join(base, "main")
    await mkdir(main)
    sh(main, "init", "-q", "-b", "main")
    sh(main, "commit", "-q", "--allow-empty", "-m", "c")
    const wt = join(base, "wt")
    sh(main, "worktree", "add", "-q", "-b", "side", wt)
    expect((await stat(join(wt, ".git"))).isFile()).toBe(true)
    await ok((g) => g.linkProject({ project: "prj_A", repo: wt }))
    await ok((g) => g.linkProject({ project: "prj_A", repo: wt }))
    await writeFile(join(wt, ".agent-os", "project.json"), "{}")
    expect(sh(wt, "status", "--porcelain")).toBe("")
  })

  test("linkProject excludes .agent-os in a submodule, where .git is a file", async () => {
    await ok((g) => g.setup(consent()))
    const lib = join(base, "lib")
    await mkdir(lib)
    sh(lib, "init", "-q", "-b", "main")
    sh(lib, "commit", "-q", "--allow-empty", "-m", "c")
    const sup = join(base, "super")
    await mkdir(sup)
    sh(sup, "init", "-q", "-b", "main")
    sh(sup, "-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub")
    const sub = join(sup, "sub")
    expect((await stat(join(sub, ".git"))).isFile()).toBe(true)
    await ok((g) => g.linkProject({ project: "prj_A", repo: sub }))
    await writeFile(join(sub, ".agent-os", "project.json"), "{}")
    expect(sh(sub, "status", "--porcelain")).toBe("")
  })

  test("linkProject refuses a project ID that links to another repo", async () => {
    await ok((g) => g.setup(consent()))
    await mkdir(join(base, "a"))
    await mkdir(join(base, "b"))
    await ok((g) => g.linkProject({ project: "prj_A", repo: join(base, "a") }))
    expect(
      await failTag((g) => g.linkProject({ project: "prj_A", repo: join(base, "b") })),
    ).toContain("ProjectLinkTaken")
  })

  test("allowWrite passes <repo>/.agent-os of a linked project, not the rest of the repo", async () => {
    await ok((g) => g.setup(consent()))
    const repo = join(base, "repo")
    await mkdir(repo)
    expect(await failTag((g) => g.allowWrite(join(repo, ".agent-os", "cache.sqlite")))).toContain(
      "WriteOutsideAllowed",
    )
    await ok((g) => g.linkProject({ project: "prj_A", repo }))
    await ok((g) => g.allowWrite(join(repo, ".agent-os", "cache.sqlite")))
    await ok((g) => g.allowWrite(join(root, "projects", "prj_A", "runs", "x.log")))
    expect(await failTag((g) => g.allowWrite(join(repo, "src", "a.ts")))).toContain(
      "WriteOutsideAllowed",
    )
  })

  test("unlinkProject removes only the link; the repo folder stays; writes are refused after", async () => {
    await ok((g) => g.setup(consent()))
    const repo = join(base, "repo")
    await mkdir(repo)
    const dir = await ok((g) => g.linkProject({ project: "prj_A", repo }))
    await writeFile(join(dir, "cache.sqlite"), "data")
    await ok((g) => g.unlinkProject("prj_A"))
    await expect(readlink(join(root, "projects", "prj_A"))).rejects.toThrow()
    expect(await readFile(join(dir, "cache.sqlite"), "utf8")).toBe("data")
    expect(await failTag((g) => g.allowWrite(join(dir, "cache.sqlite")))).toContain(
      "WriteOutsideAllowed",
    )
  })

  test("a broken link (repo deleted) does not break allowWrite for home", async () => {
    await ok((g) => g.setup(consent()))
    const repo = join(base, "repo")
    await mkdir(repo)
    await ok((g) => g.linkProject({ project: "prj_A", repo }))
    await rm(repo, { recursive: true })
    await ok((g) => g.allowWrite(join(root, "daemon.log")))
  })
})

describe("test preload", () => {
  test("bun test runs with a temp AGENT_OS_HOME", () => {
    expect(process.env.AGENT_OS_HOME).toContain("agent-os-test-home-")
  })
})
