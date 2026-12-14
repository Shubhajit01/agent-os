import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, Option, Redacted } from "effect"
import { Git } from "../Git.ts"
import { makeGitCli, rejectedRefs } from "./GitCli.ts"

let dir: string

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

const newRepo = async (name: string) => {
  const repo = join(dir, name)
  await mkdir(repo)
  sh(repo, "init", "-q", "-b", "main")
  return repo
}

const commit = async (repo: string, file: string) => {
  await writeFile(join(repo, file), file)
  sh(repo, "add", file)
  sh(repo, "commit", "-q", "-m", file)
  return sh(repo, "rev-parse", "HEAD")
}

const withGit = <A, E>(f: (git: Git["Service"]) => Effect.Effect<A, E>, git?: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* f(yield* Git)
    }).pipe(Effect.provide(makeGitCli(git ? { git } : {})), Effect.provide(BunServices.layer)),
  )

const withGitExit = <A, E>(f: (git: Git["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.exit(
      Effect.gen(function* () {
        return yield* f(yield* Git)
      }),
    ).pipe(Effect.provide(makeGitCli()), Effect.provide(BunServices.layer)),
  )

beforeAll(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "gitcli-")))
})
afterAll(() => rm(dir, { recursive: true, force: true }))

describe("GitCli: repo facts", () => {
  test("gitPath is absolute, also in a linked worktree; None outside a repo", async () => {
    const repo = await newRepo("gp")
    await commit(repo, "a.txt")
    const wt = join(dir, "gp-wt")
    sh(repo, "worktree", "add", "-q", "-b", "side", wt)
    const real = await realpath(repo)
    expect(await withGit((g) => g.gitPath(repo, "info/exclude"))).toEqual(
      Option.some(join(repo, ".git", "info", "exclude")),
    )
    // the worktree shares the info/ folder of the main repo
    expect(await withGit((g) => g.gitPath(wt, "info/exclude"))).toEqual(
      Option.some(join(real, ".git", "info", "exclude")),
    )
    const outside = join(dir, "gp-outside")
    await mkdir(outside)
    expect(await withGit((g) => g.gitPath(outside, "info/exclude"))).toEqual(Option.none())
  })

  test("repoRoot from a subfolder, None outside a repo", async () => {
    const repo = await newRepo("root")
    await mkdir(join(repo, "a", "b"), { recursive: true })
    const outside = join(dir, "plain")
    await mkdir(outside)
    expect(await withGit((g) => g.repoRoot(join(repo, "a", "b")))).toEqual(Option.some(repo))
    expect(await withGit((g) => g.repoRoot(outside))).toEqual(Option.none())
    expect(await withGit((g) => g.repoRoot(join(dir, "does-not-exist")))).toEqual(Option.none())
    expect(await withGit((g) => g.isRepo(repo))).toBe(true)
    expect(await withGit((g) => g.isRepo(outside))).toBe(false)
  })

  test("headCommit and currentBranch: none before the first commit, then set", async () => {
    const repo = await newRepo("head")
    expect(await withGit((g) => g.headCommit(repo))).toEqual(Option.none())
    expect(await withGit((g) => g.currentBranch(repo))).toEqual(Option.some("main"))
    const sha = await commit(repo, "a.txt")
    expect(await withGit((g) => g.headCommit(repo))).toEqual(Option.some(sha))
    sh(repo, "checkout", "-q", "--detach")
    expect(await withGit((g) => g.currentBranch(repo))).toEqual(Option.none())
  })

  test("remoteUrl and addRemote", async () => {
    const repo = await newRepo("remote")
    expect(await withGit((g) => g.remoteUrl(repo, "agent-os"))).toEqual(Option.none())
    await withGit((g) => g.addRemote(repo, "agent-os", "http://127.0.0.1:3330/me/remote.git"))
    expect(await withGit((g) => g.remoteUrl(repo, "agent-os"))).toEqual(
      Option.some("http://127.0.0.1:3330/me/remote.git"),
    )
    const again = await withGitExit((g) => g.addRemote(repo, "agent-os", "http://x/y.git"))
    expect(Exit.isFailure(again)).toBe(true)
  })

  test("worktree, commitsSince, changedFiles", async () => {
    const repo = await newRepo("wt")
    const base = await commit(repo, "a.txt")
    const path = join(dir, "wt-1")
    const wt = await withGit((g) =>
      g.addWorktree({ repo, branch: "agent-os/t/1", from: base, path }),
    )
    expect(wt).toEqual({ path, branch: "agent-os/t/1" })
    const c1 = await commit(path, "b.txt")
    const c2 = await commit(path, "c.txt")
    expect(await withGit((g) => g.commitsSince(path, base))).toEqual([c1, c2])
    expect(await withGit((g) => g.changedFiles(path, base))).toEqual(["b.txt", "c.txt"])
    await withGit((g) => g.removeWorktree(repo, path))
    expect(sh(repo, "worktree", "list")).not.toContain("wt-1")
  })
})

describe("GitCli: push", () => {
  test("pushes a branch to a bare remote", async () => {
    const repo = await newRepo("push")
    const sha = await commit(repo, "a.txt")
    const bare = join(dir, "push.git")
    sh(dir, "init", "-q", "--bare", bare)
    sh(repo, "remote", "add", "agent-os", bare)
    await withGit((g) =>
      g.push({
        repo,
        remote: "agent-os",
        refspecs: ["refs/heads/main:refs/heads/main"],
        auth: undefined,
      }),
    )
    expect(sh(bare, "rev-parse", "main")).toBe(sha)
  })

  test("a non-fast-forward is PushRejected, and the remote keeps its commits", async () => {
    const repo = await newRepo("nonff")
    await commit(repo, "a.txt")
    const bare = join(dir, "nonff.git")
    sh(dir, "init", "-q", "--bare", bare)
    sh(repo, "remote", "add", "agent-os", bare)
    sh(repo, "push", "-q", "agent-os", "main")
    // Another clone moves the remote ahead.
    const other = join(dir, "nonff-other")
    sh(dir, "clone", "-q", "-b", "main", bare, other)
    const ahead = await commit(other, "b.txt")
    sh(other, "push", "-q", "origin", "main")
    await commit(repo, "c.txt")
    const exit = await withGitExit((g) =>
      g.push({
        repo,
        remote: "agent-os",
        refspecs: ["refs/heads/main:refs/heads/main"],
        auth: undefined,
      }),
    )
    expect(Exit.isFailure(exit)).toBe(true)
    if (Exit.isFailure(exit)) {
      const err = exit.cause.reasons.find((r) => r._tag === "Fail")
      expect(err?._tag === "Fail" && err.error._tag).toBe("PushRejected")
    }
    expect(sh(bare, "rev-parse", "main")).toBe(ahead)
  })

  test("a forced refspec is a defect", async () => {
    const repo = await newRepo("force")
    const exit = await withGitExit((g) =>
      g.push({
        repo,
        remote: "x",
        refspecs: ["+refs/heads/main:refs/heads/main"],
        auth: undefined,
      }),
    )
    expect(Exit.isFailure(exit)).toBe(true)
    if (Exit.isFailure(exit)) expect(exit.cause.reasons.some((r) => r._tag === "Die")).toBe(true)
  })

  test("auth goes in the environment only, never in the arguments", async () => {
    const out = join(dir, "fake-git.out")
    const fake = join(dir, "fake-git")
    await writeFile(
      fake,
      `#!/bin/sh\n{ echo "ARGS $*"; echo "COUNT $GIT_CONFIG_COUNT"; echo "KEY $GIT_CONFIG_KEY_0"; echo "VALUE $GIT_CONFIG_VALUE_0"; echo "PROMPT $GIT_TERMINAL_PROMPT"; } > "${out}"\n`,
    )
    await chmod(fake, 0o755)
    await withGit(
      (g) =>
        g.push({
          repo: dir,
          remote: "agent-os",
          refspecs: ["refs/heads/main:refs/heads/main"],
          auth: { username: "agent-os", password: Redacted.make("s3cret") },
        }),
      fake,
    )
    const text = await readFile(out, "utf8")
    expect(text).toContain(
      `ARGS -C ${dir} push --porcelain -- agent-os refs/heads/main:refs/heads/main`,
    )
    expect(text).not.toMatch(/ARGS.*s3cret/)
    expect(text).toContain("COUNT 1")
    expect(text).toContain("KEY http.extraHeader")
    expect(text).toContain(`VALUE Authorization: Basic ${btoa("agent-os:s3cret")}`)
    expect(text).toContain("PROMPT 0")
  })
})

describe("rejectedRefs", () => {
  test("reads the ! lines of git push --porcelain", () => {
    const out =
      "To /tmp/x.git\n!\trefs/heads/main:refs/heads/main\t[rejected] (fetch first)\nDone\n"
    expect(rejectedRefs(out)).toEqual(["refs/heads/main"])
    expect(rejectedRefs("To x\n=\trefs/heads/a:refs/heads/a\t[up to date]\nDone\n")).toEqual([])
  })
})
