import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmod, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ProjectId, Task, TaskId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Exit, Layer, Redacted } from "effect"
import { DeviceGuard, Home, WriteOutsideAllowed } from "../../device/index.ts"
import { ForgeApi } from "../../forge/index.ts"
import { GitCli } from "../../git/index.ts"
import { FORGE_REMOTE, ProjectRegistry } from "../../project/index.ts"
import { TaskWorktrees } from "../TaskWorktrees.ts"
import { credentialEnv, makeTaskWorktreesLive, taskBranch, WORK_DIR } from "./TaskWorktreesLive.ts"

const P = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const T = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV" as TaskId
const FORGE_URL = "http://127.0.0.1:3330"

let dir: string
let home: string
let bare: string
let clone: string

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

const commit = async (repo: string, file: string) => {
  await writeFile(join(repo, file), file)
  sh(repo, "add", file)
  sh(repo, "commit", "-q", "-m", `chore: ${file}`)
  return sh(repo, "rev-parse", "HEAD")
}

/** A forge (a bare repo with `main`) and the user's clone with the `agent-os` remote. */
beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "workspaces-")))
  home = join(dir, "home")
  await mkdir(home)
  const seed = join(dir, "seed")
  await mkdir(seed)
  sh(seed, "init", "-q", "-b", "main")
  await commit(seed, "a.txt")
  bare = join(dir, "forge.git")
  sh(dir, "clone", "-q", "--bare", seed, bare)
  clone = join(dir, "clone")
  sh(dir, "clone", "-q", "-o", "origin", seed, clone)
  sh(clone, "remote", "add", FORGE_REMOTE, bare)
})
afterEach(() => rm(dir, { recursive: true, force: true }))

const task = { id: T } as Task

const layer = () =>
  makeTaskWorktreesLive({ credentialHelper: (p, t) => ["agent-os", "git-credential", p, t] }).pipe(
    Layer.provide([
      GitCli,
      Layer.succeed(ForgeApi, {
        provider: "gitea",
        getRepo: () => Effect.die("unused"),
        createRepo: () => Effect.die("unused"),
        gitAuth: Effect.succeed({ username: "agent-os", password: Redacted.make("t") }),
        findPullRequestByBranch: () => Effect.die("unused"),
        openPullRequest: () => Effect.die("unused"),
        readPullRequestFacts: () => Effect.die("unused"),
        readLogsOfFailedChecks: () => Effect.die("unused"),
        squashMergePullRequest: () => Effect.die("unused"),
        closePullRequest: () => Effect.die("unused"),
        reopenPullRequest: () => Effect.die("unused"),
        rebasePullRequestBranchOnBase: () => Effect.die("unused"),
      }),
      Layer.succeed(ProjectRegistry, {
        save: () => Effect.die("unused"),
        forget: () => Effect.die("unused"),
        setAppearance: () => Effect.die("unused"),
        list: Effect.sync(() => [
          {
            _tag: "Ok" as const,
            record: {
              id: P,
              repo: clone,
              name: "app",
              createdAt: DateTime.makeUnsafe(0),
              forge: {
                provider: "gitea" as const,
                url: FORGE_URL,
                owner: "o",
                name: "app",
                branch: "main",
              },
            },
          },
        ]),
      }),
      Layer.succeed(Home, {
        root: home,
        socketPath: join(home, "daemon.sock"),
        pidPath: join(home, "daemon.pid"),
        logPath: join(home, "daemon.log"),
      }),
      Layer.succeed(DeviceGuard, {
        state: Effect.succeed("ready" as const),
        setup: () => Effect.void,
        ensureReady: Effect.void,
        removeHome: () => Effect.die("unused"),
        allowWrite: (path) =>
          path.startsWith(`${home}/`)
            ? Effect.void
            : Effect.fail(new WriteOutsideAllowed({ path })),
      }),
    ]),
    Layer.provide(BunServices.layer),
  )

const run = <A, E>(body: (w: TaskWorktrees["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromiseExit(Effect.flatMap(TaskWorktrees, body).pipe(Effect.provide(layer())))

const ok = <A, E>(exit: Exit.Exit<A, E>) => {
  if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
  return exit.value
}

describe("TaskWorktreesLive", () => {
  test("a new task: a work tree on agent-os/<task> from the forge's main; the user's clone is untouched", async () => {
    await writeFile(join(clone, "wip.txt"), "the user's own change")
    const status = sh(clone, "status", "--porcelain")
    const head = sh(clone, "rev-parse", "HEAD")
    const main = sh(bare, "rev-parse", "main")
    const ws = ok(await run((w) => w.prepareWorktree(P, task)))
    expect(ws.path).toBe(join(home, WORK_DIR, P, T))
    expect(ws.branch).toBe(taskBranch(T))
    expect(ws.base).toBe(main)
    expect(ws.baseBranch).toBe("main")
    expect(sh(ws.path, "rev-parse", "HEAD")).toBe(main)
    expect(sh(ws.path, "branch", "--show-current")).toBe(`agent-os/${T}`)
    expect(sh(clone, "status", "--porcelain")).toBe(status)
    expect(sh(clone, "rev-parse", "HEAD")).toBe(head)
    expect((await stat(join(home, WORK_DIR, P))).mode & 0o777).toBe(0o700)
    expect(ws.env.GIT_CONFIG_VALUE_1).toBe(`!'agent-os' 'git-credential' '${P}' '${T}'`)
    expect(JSON.stringify(ws.env)).not.toContain("password")
  })

  test("a pushed branch resumes; base is the fork point after main moved on", async () => {
    const other = join(dir, "other")
    sh(dir, "clone", "-q", bare, other)
    const fork = sh(other, "rev-parse", "HEAD")
    sh(other, "checkout", "-q", "-b", `agent-os/${T}`)
    const tip = await commit(other, "half.txt")
    sh(other, "push", "-q", "origin", `agent-os/${T}`)
    sh(other, "checkout", "-q", "main")
    await commit(other, "b.txt")
    sh(other, "push", "-q", "origin", "main")

    const ws = ok(await run((w) => w.prepareWorktree(P, task)))
    expect(sh(ws.path, "rev-parse", "HEAD")).toBe(tip)
    expect(ws.base).toBe(fork)
  })

  test("leftovers of a crash go first: a work tree with changes, or a plain folder", async () => {
    const first = ok(await run((w) => w.prepareWorktree(P, task)))
    await writeFile(join(first.path, "dirty.txt"), "x")
    const again = ok(await run((w) => w.prepareWorktree(P, task)))
    expect(sh(again.path, "status", "--porcelain")).toBe("")

    ok(await run((w) => w.removeWorktree(P, again)))
    await mkdir(again.path, { recursive: true })
    await writeFile(join(again.path, "junk"), "x")
    const third = ok(await run((w) => w.prepareWorktree(P, task)))
    expect(sh(third.path, "status", "--porcelain")).toBe("")
  })

  test("remove: the work tree and its folder go; the branch stays", async () => {
    const ws = ok(await run((w) => w.prepareWorktree(P, task)))
    ok(await run((w) => w.removeWorktree(P, ws)))
    expect(sh(clone, "worktree", "list")).not.toContain(T)
    expect(await stat(ws.path).catch(() => "gone")).toBe("gone")
    expect(sh(clone, "branch", "--list", `agent-os/${T}`)).toContain(T)
  })

  test("leftover work trees of the listed tasks go; a task with none is no error", async () => {
    const ws = ok(await run((w) => w.prepareWorktree(P, task)))
    await writeFile(join(ws.path, "dirty.txt"), "x")
    const noWorktree = "tsk_01CRZ3NDEKTSV4RRFFQ69G5FAV" as TaskId
    ok(await run((w) => w.removeLeftoverWorktrees(P, [T, noWorktree])))
    expect(sh(clone, "worktree", "list")).not.toContain(T)
    expect(await stat(ws.path).catch(() => "gone")).toBe("gone")
    expect(sh(clone, "branch", "--list", `agent-os/${T}`)).toContain(T)
  })

  test("an unknown project is ProjectNotFound", async () => {
    const exit = await run((w) =>
      w.prepareWorktree("prj_01BRZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId, task),
    )
    expect(Exit.isFailure(exit) && String(exit.cause)).toContain("ProjectNotFound")
  })
})

describe("credentialEnv", () => {
  test("git asks only our helper for the forge URL, and the user's helpers for other hosts", async () => {
    const d = await realpath(await mkdtemp(join(tmpdir(), "cred-")))
    try {
      const helper = join(d, "helper")
      await writeFile(helper, "#!/bin/sh\necho username=agent-os\necho password=from-daemon\n")
      await chmod(helper, 0o755)
      const userHelper = join(d, "user-helper")
      await writeFile(userHelper, "#!/bin/sh\necho username=me\necho password=from-user\n")
      await chmod(userHelper, 0o755)
      // The user's helper, in their global config: git reads it before the environment.
      const global = join(d, "gitconfig")
      await writeFile(global, `[credential]\n\thelper = ${userHelper}\n`)
      const fill = (host: string) =>
        execFileSync("git", ["credential", "fill"], {
          input: `protocol=http\nhost=${host}\n\n`,
          env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: global,
            GIT_CONFIG_NOSYSTEM: "1",
            ...credentialEnv(FORGE_URL, [helper]),
          },
        }).toString()
      expect(fill("127.0.0.1:3330")).toContain("password=from-daemon")
      expect(fill("example.com")).toContain("password=from-user")
    } finally {
      await rm(d, { recursive: true, force: true })
    }
  })
})
