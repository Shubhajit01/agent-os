import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, Layer, Option, Redacted } from "effect"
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
    }).pipe(Effect.provide(makeGitCli(git ? { git } : {}).pipe(Layer.provide(BunServices.layer)))),
  )

const withGitExit = <A, E>(f: (git: Git["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.exit(
      Effect.gen(function* () {
        return yield* f(yield* Git)
      }),
    ).pipe(Effect.provide(makeGitCli().pipe(Layer.provide(BunServices.layer)))),
  )

beforeAll(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "gitcli-")))
})
afterAll(() => rm(dir, { recursive: true, force: true }))

describe("GitCli: repo facts", () => {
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

  test("makeRepositoryWithFirstCommit commits the files on main, but not secrets or ignored files", async () => {
    const folder = join(dir, "plain-folder")
    await mkdir(join(folder, "src", "keys"), { recursive: true })
    await writeFile(join(folder, "README.md"), "notes")
    await writeFile(join(folder, "src", "app.ts"), "app")
    await writeFile(join(folder, ".gitignore"), "build/\n")
    await mkdir(join(folder, "build"))
    await writeFile(join(folder, "build", "out.js"), "out")
    await writeFile(join(folder, ".env"), "TOKEN=1")
    await writeFile(join(folder, "src", ".env.local"), "TOKEN=2")
    await writeFile(join(folder, "src", "keys", "server.pem"), "key")
    await withGit((git) => git.makeRepositoryWithFirstCommit(folder))
    expect(sh(folder, "branch", "--show-current")).toBe("main")
    expect(sh(folder, "ls-files").split("\n").sort()).toEqual([
      ".gitignore",
      "README.md",
      "src/app.ts",
    ])
    expect(sh(folder, "log", "--format=%s")).toBe("First commit, made by Agent OS")
  })

  test("a folder that holds a repository, or too many files, stays as it is", async () => {
    const holder = join(dir, "holds-a-repo")
    await mkdir(join(holder, "inner"), { recursive: true })
    sh(join(holder, "inner"), "init", "-q")
    await writeFile(join(holder, "inner", "app.ts"), "app")
    await writeFile(join(holder, "README.md"), "notes")
    const holds = await withGitExit((git) => git.makeRepositoryWithFirstCommit(holder))
    expect(String(holds)).toContain("FolderHoldsRepositories")
    expect(existsSync(join(holder, ".git"))).toBe(false)
    const big = join(dir, "too-many-files")
    await mkdir(big)
    for (const name of ["a", "b", "c"]) await writeFile(join(big, name), name)
    const tooBig = await Effect.runPromiseExit(
      Effect.flatMap(Git, (git) => git.makeRepositoryWithFirstCommit(big)).pipe(
        Effect.provide(
          makeGitCli({ firstCommitFileLimit: 2 }).pipe(Layer.provide(BunServices.layer)),
        ),
      ),
    )
    expect(String(tooBig)).toContain("FolderTooBigForFirstCommit")
    expect(existsSync(join(big, ".git"))).toBe(false)
  })

  test("after a stop between the init and the commit, it goes on; the commit is never signed", async () => {
    const folder = join(dir, "stopped-half-way")
    await mkdir(folder)
    await writeFile(join(folder, "README.md"), "notes")
    sh(folder, "init", "-q", "-b", "main")
    sh(folder, "config", "commit.gpgsign", "true")
    sh(folder, "config", "gpg.program", "agent-os-no-such-gpg")
    await withGit((git) => git.makeRepositoryWithFirstCommit(folder))
    expect(sh(folder, "ls-files")).toBe("README.md")
  })

  test("a project ID moves with the folder, git log does not show it, and it goes with the refs", async () => {
    const repo = await newRepo("project-id")
    const head = await commit(repo, "a.txt")
    expect(await withGit((g) => g.savedProjectIds(repo))).toEqual([])
    await withGit((g) => g.saveProjectId(repo, "prj_1"))
    await withGit((g) => g.saveProjectId(repo, "prj_1"))
    const moved = join(dir, "project-id-moved")
    await rename(repo, moved)
    expect(await withGit((g) => g.savedProjectIds(moved))).toEqual(["prj_1"])
    expect(sh(moved, "log", "--all", "--decorate", "--format=%D")).toBe("HEAD -> main")
    sh(moved, "update-ref", "refs/agent-os/forge/main", head)
    await withGit((g) => g.deleteRefsOfAgentOs(moved))
    expect(sh(moved, "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main")
  })

  test("removeRemote removes it, and a second time is no error; pruneWorktrees runs", async () => {
    const repo = await newRepo("remove-remote")
    sh(repo, "remote", "add", "agent-os", "http://127.0.0.1:3330/me/r.git")
    expect(await withGit((g) => g.remoteUrl(repo, "agent-os"))).toEqual(
      Option.some("http://127.0.0.1:3330/me/r.git"),
    )
    await withGit((g) => g.removeRemote(repo, "agent-os"))
    expect(await withGit((g) => g.remoteUrl(repo, "agent-os"))).toEqual(Option.none())
    await withGit((g) => g.removeRemote(repo, "agent-os"))
    await withGit((g) => g.pruneWorktrees(repo))
  })
})

describe("GitCli: push", () => {
  test("pushes a branch to a bare remote", async () => {
    const repo = await newRepo("push")
    const sha = await commit(repo, "a.txt")
    const bare = join(dir, "push.git")
    sh(dir, "init", "-q", "--bare", bare)
    await withGit((g) =>
      g.push({
        gitHooks: "Run",
        repo,
        url: bare,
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
    sh(repo, "push", "-q", bare, "main")
    // Another clone moves the remote ahead.
    const other = join(dir, "nonff-other")
    sh(dir, "clone", "-q", "-b", "main", bare, other)
    const ahead = await commit(other, "b.txt")
    sh(other, "push", "-q", "origin", "main")
    await commit(repo, "c.txt")
    const exit = await withGitExit((g) =>
      g.push({
        gitHooks: "Run",
        repo,
        url: bare,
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
        gitHooks: "Run",
        repo,
        url: "x",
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
          gitHooks: "Run",
          repo: dir,
          url: "http://forge/app.git",
          refspecs: ["refs/heads/main:refs/heads/main"],
          auth: { username: "agent-os", password: Redacted.make("s3cret") },
        }),
      fake,
    )
    const text = await readFile(out, "utf8")
    expect(text).toContain(
      `ARGS -C ${dir} push --porcelain -- http://forge/app.git refs/heads/main:refs/heads/main`,
    )
    expect(text).not.toMatch(/ARGS.*s3cret/)
    expect(text).toContain("COUNT 1")
    expect(text).toContain("KEY http.extraHeader")
    expect(text).toContain(`VALUE Authorization: Basic ${btoa("agent-os:s3cret")}`)
    expect(text).toContain("PROMPT 0")
  })
})

describe("GitCli: undoChangesNotStaged", () => {
  /** What `change` does in the work tree, undone, as a command of the project gets it. */
  const undoAfter = async (worktree: string, change: () => Promise<unknown>) => {
    const newFilesToKeep = await withGit((g) => g.newFiles(worktree))
    await change()
    await withGit((g) => g.undoChangesNotStaged({ worktree, newFilesToKeep }))
  }
  const exists = (repo: string, file: string) => existsSync(join(repo, file))

  test("tracked files are back and new files go; ignored files and the new files from before stay", async () => {
    const repo = await newRepo("undo")
    await commit(repo, "changed.txt")
    await commit(repo, "deleted.txt")
    await writeFile(join(repo, ".gitignore"), "node_modules/")
    sh(repo, "add", "-A")
    sh(repo, "commit", "-q", "-m", "ignore")
    const fromBefore = [".env", "a [b]*?! #.key", "back\\slash.key", "sub/.env"]
    await mkdir(join(repo, "sub"))
    for (const file of fromBefore) await writeFile(join(repo, file), "x")
    await undoAfter(repo, async () => {
      await writeFile(join(repo, "changed.txt"), "other")
      await rm(join(repo, "deleted.txt"))
      await mkdir(join(repo, "node_modules"))
      await writeFile(join(repo, "node_modules/x.js"), "x")
      await mkdir(join(repo, "coverage"))
      await writeFile(join(repo, "coverage/a.html"), "x")
      await writeFile(join(repo, "sub/new.txt"), "x")
      await mkdir(join(repo, "fixture"))
      sh(join(repo, "fixture"), "init", "-q")
    })
    expect(sh(repo, "diff", "--name-only")).toBe("")
    expect(new Set(await withGit((g) => g.newFiles(repo)))).toEqual(new Set(fromBefore))
    expect(exists(repo, "node_modules/x.js")).toBe(true)
    expect(exists(repo, "fixture")).toBe(false)
  })

  test("a started merge stays; a repository with no file is not an error", async () => {
    const repo = await newRepo("undo-merge")
    await commit(repo, "a.txt")
    sh(repo, "checkout", "-q", "-b", "other")
    const other = await commit(repo, "b.txt")
    sh(repo, "checkout", "-q", "main")
    await commit(repo, "c.txt")
    await withGit((g) => g.mergeWithoutCommit({ worktree: repo, commit: other }))
    await undoAfter(repo, () => writeFile(join(repo, "b.txt"), "other"))
    expect(await withGit((g) => g.mergeWasStarted(repo))).toBe(true)
    expect(await readFile(join(repo, "b.txt"), "utf8")).toBe("b.txt")

    const empty = await newRepo("undo-empty")
    sh(empty, "commit", "-q", "--allow-empty", "-m", "first")
    await undoAfter(empty, () => writeFile(join(empty, "x.txt"), "x"))
    expect(exists(empty, "x.txt")).toBe(false)
  })
})

describe("GitCli: commitAllChanges", () => {
  const commitAll = (worktree: string, message = "feat: work") =>
    withGit((g) => g.commitAllChanges({ worktree, message }))
  const filesOfLastCommit = (repo: string) =>
    sh(repo, "show", "--name-only", "--format=", "HEAD").split("\n").sort()

  test("commits new, changed and deleted files; ignored files stay out; then there is nothing to commit", async () => {
    const repo = await newRepo("commit-all")
    await commit(repo, "changed.txt")
    await commit(repo, "deleted.txt")
    await writeFile(join(repo, ".gitignore"), "ignored.txt")
    await writeFile(join(repo, "ignored.txt"), "x")
    await writeFile(join(repo, "changed.txt"), "other")
    await rm(join(repo, "deleted.txt"))
    expect(await commitAll(repo)).toEqual({ secretsLeftOut: [] })
    expect(filesOfLastCommit(repo)).toEqual([".gitignore", "changed.txt", "deleted.txt"])
    expect(sh(repo, "log", "-1", "--format=%s")).toBe("feat: work")
    await commitAll(repo, "feat: again")
    expect(sh(repo, "log", "-1", "--format=%s")).toBe("feat: work")
  })

  test("a new secret file stays out; a template, and a file that git tracks already, go in", async () => {
    const repo = await newRepo("commit-secrets")
    await commit(repo, ".npmrc")
    await writeFile(join(repo, ".npmrc"), "changed")
    await writeFile(join(repo, ".env"), "TOKEN=1")
    await writeFile(join(repo, ".env.example"), "TOKEN=")
    expect(await commitAll(repo)).toEqual({ secretsLeftOut: [".env"] })
    expect(filesOfLastCommit(repo)).toEqual([".env.example", ".npmrc"])
  })

  test("a repository inside, staged already or not, fails and commits nothing", async () => {
    for (const [name, stagedByTheAgent] of [
      ["holds-new", false],
      ["holds-staged", true],
    ] as const) {
      const repo = await newRepo(name)
      const first = await commit(repo, "a.txt")
      await mkdir(join(repo, "app"))
      sh(join(repo, "app"), "init", "-q")
      await commit(join(repo, "app"), "b.txt")
      if (stagedByTheAgent) sh(repo, "add", "-A")
      const exit = await withGitExit((g) => g.commitAllChanges({ worktree: repo, message: "x" }))
      expect(String(exit)).toContain("FolderHoldsRepositories")
      expect(sh(repo, "rev-parse", "HEAD")).toBe(first)
    }
  })

  test("a new secret file that is staged already stays out", async () => {
    const repo = await newRepo("commit-staged-secret")
    await commit(repo, "a.txt")
    await writeFile(join(repo, ".env"), "TOKEN=1")
    sh(repo, "add", "-A")
    expect(await commitAll(repo)).toEqual({ secretsLeftOut: [".env"] })
    expect(sh(repo, "ls-files")).toBe("a.txt")
  })

  test("a secret file that the other side of a merge has goes in", async () => {
    const repo = await newRepo("commit-merged-secret")
    await commit(repo, "a.txt")
    sh(repo, "checkout", "-q", "-b", "side")
    await commit(repo, ".npmrc")
    sh(repo, "checkout", "-q", "main")
    await commit(repo, "b.txt")
    sh(repo, "merge", "-q", "--no-commit", "side")
    expect(await commitAll(repo)).toEqual({ secretsLeftOut: [] })
    expect(sh(repo, "ls-files").split("\n")).toEqual([".npmrc", "a.txt", "b.txt"])
  })

  test("ends a merge that was started, also when the files are as before", async () => {
    const repo = await newRepo("commit-merge")
    await commit(repo, "a.txt")
    sh(repo, "checkout", "-q", "-b", "side")
    await commit(repo, "side.txt")
    sh(repo, "checkout", "-q", "main")
    await commit(repo, "b.txt")
    sh(repo, "merge", "-q", "--no-commit", "-s", "ours", "side")
    await commitAll(repo)
    expect(sh(repo, "log", "-1", "--format=%P").split(" ")).toHaveLength(2)
  })

  test("commit and push run no git hook of the repository", async () => {
    const repo = await newRepo("commit-hooks")
    await commit(repo, "a.txt")
    sh(dir, "init", "-q", "--bare", "hooks.git")
    for (const hook of ["pre-commit", "pre-push"]) {
      await writeFile(join(repo, ".git", "hooks", hook), "#!/bin/sh\nexit 1\n", { mode: 0o755 })
    }
    await writeFile(join(repo, "b.txt"), "x")
    await commitAll(repo)
    await withGit((g) =>
      g.push({
        gitHooks: "Skip",
        repo,
        url: join(dir, "hooks.git"),
        refspecs: ["HEAD:refs/heads/main"],
        auth: undefined,
      }),
    )
    expect(sh(join(dir, "hooks.git"), "log", "-1", "--format=%s", "main")).toBe("feat: work")
  })
})

describe("GitCli: mergeWithoutCommit", () => {
  const mergeSide = (worktree: string) =>
    withGit((g) => g.mergeWithoutCommit({ worktree, commit: "side" }))

  const newRepoWithSideBranch = async (name: string, fileOnSide: string) => {
    const repo = await newRepo(name)
    await commit(repo, "a.txt")
    sh(repo, "checkout", "-q", "-b", "side")
    await writeFile(join(repo, fileOnSide), "theirs")
    sh(repo, "add", "-A")
    sh(repo, "commit", "-q", "-m", "theirs")
    sh(repo, "checkout", "-q", "main")
    return repo
  }

  test("with no conflict, the merge waits for its commit and no file is named", async () => {
    const repo = await newRepoWithSideBranch("merge-clean", "side.txt")
    const head = sh(repo, "rev-parse", "HEAD")
    expect(await mergeSide(repo)).toEqual({ filesInConflict: [] })
    expect(sh(repo, "rev-parse", "HEAD")).toBe(head)
    expect(sh(repo, "rev-parse", "MERGE_HEAD")).toBe(sh(repo, "rev-parse", "side"))
  })

  test("with a conflict, it names the files", async () => {
    const repo = await newRepoWithSideBranch("merge-conflict", "a.txt")
    await writeFile(join(repo, "a.txt"), "ours")
    sh(repo, "commit", "-q", "-am", "ours")
    expect(await mergeSide(repo)).toEqual({ filesInConflict: ["a.txt"] })
  })

  test("a commit that is not there is a GitError", async () => {
    const repo = await newRepo("merge-nothing")
    await commit(repo, "a.txt")
    const exit = await withGitExit((g) => g.mergeWithoutCommit({ worktree: repo, commit: "side" }))
    expect(String(exit)).toContain("GitError")
  })
})

describe("GitCli: work trees for task attempts", () => {
  /** A bare forge with `main`, and the user's clone of it. */
  const setUp = async (name: string) => {
    const seed = await newRepo(`${name}-seed`)
    const base = await commit(seed, "a.txt")
    const bare = join(dir, `${name}.git`)
    sh(dir, "clone", "-q", "--bare", seed, bare)
    const clone = join(dir, `${name}-clone`)
    sh(dir, "clone", "-q", bare, clone)
    return { base, bare, clone }
  }

  test("fetch, worktree, commits, diff, log, push, remote head, remove", async () => {
    const { base, bare, clone } = await setUp("wt")
    const wt = join(dir, "wt-work", "tsk_1")
    const before = sh(clone, "status", "--porcelain")
    const result = await withGit((g) =>
      Effect.gen(function* () {
        const fetched = yield* g.fetch({
          repo: clone,
          url: bare,
          branch: "main",
          auth: undefined,
        })
        const none = yield* g.remoteHead({
          repo: clone,
          url: bare,
          branch: "agent-os/tsk_1",
          auth: undefined,
        })
        yield* g.addWorktree({ repo: clone, path: wt, branch: "agent-os/tsk_1", from: fetched })
        const cleanAtStart = yield* g.isClean(wt)
        return { fetched, none, cleanAtStart }
      }),
    )
    expect(sh(clone, "rev-parse", "agent-os/forge/main")).toBe(base)
    expect(sh(clone, "remote")).toBe("origin")
    expect(result).toEqual({ fetched: base, none: Option.none(), cleanAtStart: true })

    // The agent's work: a change, a rename, a new file with a space, two commits.
    await writeFile(join(wt, "a.txt"), "changed")
    await writeFile(join(wt, " b c.txt"), "new")
    expect(await withGit((g) => g.isClean(wt))).toBe(false)
    sh(wt, "add", "-A")
    sh(wt, "commit", "-q", "-m", "feat(x): first")
    sh(wt, "mv", "a.txt", "d.txt")
    sh(wt, "commit", "-q", "-m", "fix(x): second")
    sh(wt, "push", "-q", bare, "HEAD:refs/heads/agent-os/tsk_1")
    const head = sh(wt, "rev-parse", "HEAD")

    const after = await withGit((g) =>
      Effect.gen(function* () {
        return {
          clean: yield* g.isClean(wt),
          diff: [...(yield* g.diffNames(wt, base))].sort(),
          log: (yield* g.log(wt, base)).map((c) => c.subject),
          logShas: (yield* g.log(wt, base)).map((c) => c.sha),
          forkPoint: yield* g.mergeBase(clone, base, head),
          remote: yield* g.remoteHead({
            repo: clone,
            url: bare,
            branch: "agent-os/tsk_1",
            auth: undefined,
          }),
        }
      }),
    )
    expect(after.clean).toBe(true)
    expect(after.diff).toEqual([" b c.txt", "a.txt", "d.txt"])
    expect(after.log).toEqual(["feat(x): first", "fix(x): second"])
    expect(after.logShas.at(-1)).toBe(head)
    expect(after.forkPoint).toBe(base)
    expect(after.remote).toEqual(Option.some(head))

    await withGit((g) =>
      Effect.gen(function* () {
        yield* g.removeWorktree(clone, wt)
        yield* g.removeWorktree(clone, wt) // a second time: not an error
      }),
    )
    expect(sh(clone, "worktree", "list")).not.toContain("tsk_1")
    expect(sh(clone, "branch", "--list", "agent-os/tsk_1")).toContain("agent-os/tsk_1")
    expect(sh(clone, "status", "--porcelain")).toBe(before)
  })

  test("addWorktree -B moves the branch to the new start; a dirty work tree is removed", async () => {
    const { base, clone } = await setUp("again")
    const wt = join(dir, "again-work", "tsk_2")
    await withGit((g) =>
      g.addWorktree({ repo: clone, path: wt, branch: "agent-os/tsk_2", from: base }),
    )
    await writeFile(join(wt, "half.txt"), "left by a crash")
    sh(wt, "add", "half.txt")
    sh(wt, "commit", "-q", "-m", "chore: half")
    await writeFile(join(wt, "dirty.txt"), "x")
    const head = await withGit((g) =>
      Effect.gen(function* () {
        yield* g.removeWorktree(clone, wt)
        yield* g.addWorktree({ repo: clone, path: wt, branch: "agent-os/tsk_2", from: base })
        return yield* g.log(wt, base)
      }),
    )
    expect(head).toEqual([])
  })

  test("deleteLocalCopiesOfBranch deletes the branch and the copy of the forge branch, twice with no error", async () => {
    const { base, clone } = await setUp("delete")
    sh(clone, "branch", "agent-os/tsk_3", base)
    sh(clone, "update-ref", "refs/agent-os/forge/agent-os/tsk_3", base)
    await withGit((g) =>
      Effect.gen(function* () {
        yield* g.deleteLocalCopiesOfBranch({
          repo: clone,
          branch: "agent-os/tsk_3",
        })
        yield* g.deleteLocalCopiesOfBranch({
          repo: clone,
          branch: "agent-os/tsk_3",
        })
      }),
    )
    expect(sh(clone, "branch", "--list", "agent-os/tsk_3")).toBe("")
    expect(sh(clone, "for-each-ref", "refs/agent-os/")).toBe("")
    expect(sh(clone, "rev-parse", "HEAD")).toBe(base)
  })

  test("two tasks that start at the same moment both fetch the moved base branch", async () => {
    const { bare, clone } = await setUp("same-moment")
    const other = join(dir, "same-moment-other")
    sh(dir, "clone", "-q", bare, other)
    const fetchBase = (git: Git["Service"]) =>
      git.fetch({ repo: clone, url: bare, branch: "main", auth: undefined })
    await withGit(fetchBase)
    for (const file of ["m1", "m2", "m3"]) {
      const merged = await commit(other, file)
      sh(other, "push", "-q", "origin", "main")
      const fetched = await withGit((git) =>
        Effect.all(
          Array.from({ length: 6 }, () => fetchBase(git)),
          { concurrency: "unbounded" },
        ),
      )
      expect(new Set(fetched)).toEqual(new Set([merged]))
    }
  })

  test("a fetch waits for a ref that another git process holds", async () => {
    const { base, bare, clone } = await setUp("held-ref")
    const lock = join(clone, ".git", "refs", "agent-os", "forge", "main.lock")
    await mkdir(dirname(lock), { recursive: true })
    await writeFile(lock, "")
    const fetched = withGit((git) =>
      git.fetch({ repo: clone, url: bare, branch: "main", auth: undefined }),
    )
    await Bun.sleep(250)
    await rm(lock)
    expect(await fetched).toBe(base)
  })

  test("errors: a fetch of a missing branch is a GitError", async () => {
    const { bare, clone } = await setUp("err")
    const exit = await withGitExit((g) =>
      g.fetch({ repo: clone, url: bare, branch: "nope", auth: undefined }),
    )
    expect(Exit.isFailure(exit)).toBe(true)
  })
})

describe("GitCli: moveOpenBranchForward", () => {
  /** The user's repo on `main`, and a merged commit that writes `a.txt`, `new.txt` and `.env`. */
  const setUpMergedCommit = async (name: string) => {
    const repo = await newRepo(name)
    await writeFile(join(repo, ".gitignore"), ".env\n")
    sh(repo, "add", ".gitignore")
    await commit(repo, "a.txt")
    await commit(repo, "mine.txt")
    sh(repo, "switch", "-q", "-c", "merged")
    await writeFile(join(repo, "a.txt"), "merged")
    await writeFile(join(repo, "new.txt"), "merged")
    await writeFile(join(repo, ".env"), "merged")
    sh(repo, "add", "-f", "a.txt", "new.txt", ".env")
    sh(repo, "commit", "-q", "-m", "feat: merged")
    const merged = sh(repo, "rev-parse", "HEAD")
    sh(repo, "switch", "-q", "main")
    return { repo, merged }
  }

  test("the files arrive, work in other files stays, and no hook runs", async () => {
    const { repo, merged } = await setUpMergedCommit("forward")
    await writeFile(join(repo, "mine.txt"), "my work")
    const hook = join(repo, ".git", "hooks", "post-merge")
    await writeFile(hook, "#!/bin/sh\ntouch hook-ran\n")
    await chmod(hook, 0o755)
    expect(await withGit((git) => git.countCommitsApart(repo, merged))).toEqual({
      onlyInHead: 0,
      onlyInCommit: 1,
    })
    await withGit((git) => git.moveOpenBranchForward(repo, merged))
    expect(sh(repo, "rev-parse", "main")).toBe(merged)
    expect(await readFile(join(repo, "new.txt"), "utf8")).toBe("merged")
    expect(await readFile(join(repo, "mine.txt"), "utf8")).toBe("my work")
    expect(existsSync(join(repo, "hook-ran"))).toBe(false)
  })

  test.each([
    ["a changed file", "a.txt"],
    ["a file that git does not track", "new.txt"],
    ["a file that git ignores", ".env"],
  ])("%s in the way: nothing changes", async (_what, file) => {
    const { repo, merged } = await setUpMergedCommit(`in-the-way-${file}`)
    const before = sh(repo, "rev-parse", "HEAD")
    await writeFile(join(repo, file), "my work")
    const error = await withGit((git) => Effect.flip(git.moveOpenBranchForward(repo, merged)))
    expect(error).toMatchObject({ _tag: "FilesInTheWay", files: [file] })
    expect(await readFile(join(repo, file), "utf8")).toBe("my work")
    expect(sh(repo, "rev-parse", "HEAD")).toBe(before)
  })

  test("a folder with files that git ignores in the way: names the folder", async () => {
    const repo = await newRepo("folder-in-the-way")
    await writeFile(join(repo, ".gitignore"), "build/\n")
    sh(repo, "add", ".gitignore")
    await commit(repo, "a.txt")
    sh(repo, "switch", "-q", "-c", "merged")
    const merged = await commit(repo, "build")
    sh(repo, "switch", "-q", "main")
    await mkdir(join(repo, "build"))
    await writeFile(join(repo, "build", "mine.txt"), "my work")
    const error = await withGit((git) => Effect.flip(git.moveOpenBranchForward(repo, merged)))
    expect(error).toMatchObject({ _tag: "FilesInTheWay", files: ["build"] })
  })

  test("the branch moves also when the user's git config asks for squash merges", async () => {
    const { repo, merged } = await setUpMergedCommit("squash-config")
    sh(repo, "config", "branch.main.mergeOptions", "--squash")
    await withGit((git) => git.moveOpenBranchForward(repo, merged))
    expect(sh(repo, "rev-parse", "main")).toBe(merged)
  })

  test("a branch with its own commits does not move", async () => {
    const { repo, merged } = await setUpMergedCommit("own-commits")
    const own = await commit(repo, "own.txt")
    expect(await withGit((git) => git.countCommitsApart(repo, merged))).toEqual({
      onlyInHead: 1,
      onlyInCommit: 1,
    })
    const error = await withGit((git) => Effect.flip(git.moveOpenBranchForward(repo, merged)))
    expect(error._tag).toBe("GitError")
    expect(sh(repo, "rev-parse", "HEAD")).toBe(own)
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
