import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type MergedCodeStatus, type ProjectId, ProjectNotFound } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Exit, Fiber, Layer, Option, Redacted } from "effect"
import { TestClock } from "effect/testing"
import fc from "fast-check"
import { ForgeApi, ForgeApiError, ForgeConnectionStore, type ForgeRepo } from "../../forge/index.ts"
import { FilesInTheWay, FolderHoldsRepositories, Git, GitError } from "../../git/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { type ProjectRecord, ProjectRegistry } from "../ProjectRegistry.ts"
import { type InitInput, Projects } from "../Projects.ts"
import { forgeRepoName, ProjectsLive } from "./ProjectsLive.ts"

/** One in-memory world: a repo, the forge, the device. `failAt` fails the n-th call of a step. */
const world = (opts: { forge?: boolean; head?: boolean; branch?: string | null } = {}) => {
  const w = {
    root: "/work/my app",
    /** A symbolic link to `root`, as a folder picker can list it; git gives `root`. */
    linkToRoot: undefined as string | undefined,
    /** Repositories inside a plain folder, as `checkFolderCanBecomeRepository` finds them. */
    repositoriesInside: [] as Array<string>,
    head: opts.head ?? true,
    branch: opts.branch === undefined ? "main" : opts.branch,
    remotes: new Map<string, string>(),
    pushes: [] as Array<string>,
    forgeRepos: new Map<string, ForgeRepo>(),
    created: [] as Array<string>,
    connected: opts.forge ?? true,
    /** Repo folders that exist. */
    dirs: new Set<string>(["/work/my app"]),
    records: new Map<string, ProjectRecord>(),
    /** How the user's folder differs from the merged code on the forge. */
    commitsApart: { onlyInHead: 0, onlyInCommit: 0 },
    /** Why git does not move the user's folder. */
    moveError: undefined as FilesInTheWay | GitError | undefined,
    /** The forge takes the fetch and never answers. */
    forgeHangs: false,
    failAt: new Map<string, number>(),
    calls: new Map<string, number>(),
    log: [] as Array<string>,
  }
  const failing = (step: string) => {
    const n = (w.calls.get(step) ?? 0) + 1
    w.calls.set(step, n)
    return w.failAt.get(step) === n
  }
  const repoOf = (name: string): ForgeRepo => ({
    ref: { owner: "agent-os", name },
    cloneUrl: `http://forge/agent-os/${name}.git`,
    webUrl: `http://forge/agent-os/${name}`,
    defaultBranch: "main",
    private: true,
    empty: false,
  })

  const git = Layer.succeed(Git, {
    commitAllChanges: () => Effect.die("unused"),
    newFiles: () => Effect.die("unused"),
    undoChangesNotStaged: () => Effect.die("unused"),
    mergeWasStarted: () => Effect.die("unused"),
    checkFolderCanBecomeRepository: (folder) =>
      w.repositoriesInside.length > 0
        ? Effect.fail(
            new FolderHoldsRepositories({ folder, repositories: w.repositoriesInside, reason: "" }),
          )
        : Effect.void,
    makeRepositoryWithFirstCommit: (folder) =>
      Effect.sync(() => {
        w.log.push(`makeRepository ${folder}`)
        w.root = folder
        w.head = true
        w.dirs.add(folder)
      }),
    isRepo: (p) => Effect.succeed(p.startsWith(w.root)),
    repoRoot: (p) =>
      Effect.succeed(
        p.startsWith(w.root) || (w.linkToRoot !== undefined && p.startsWith(w.linkToRoot))
          ? Option.some(w.root)
          : Option.none(),
      ),
    headCommit: () => Effect.succeed(w.head ? Option.some("abc") : Option.none()),
    currentBranch: () => Effect.succeed(Option.fromNullishOr(w.branch)),
    remoteUrl: (_repo, name) => Effect.succeed(Option.fromNullishOr(w.remotes.get(name))),
    addRemote: (_repo, name, url) =>
      Effect.sync(() => {
        w.log.push(`addRemote ${name}`)
        w.remotes.set(name, url)
      }),
    removeRemote: () => Effect.die("unused"),
    pruneWorktrees: () => Effect.die("unused"),
    push: ({ remote, refspecs, auth }) =>
      failing("push")
        ? Effect.fail(new GitError({ command: "git push", exitCode: 128, stderr: "down" }))
        : Effect.sync(() => {
            w.log.push(`push ${remote} ${refspecs.join(" ")} as ${auth?.username}`)
            w.pushes.push(refspecs.join(" "))
          }),
    fetch: () => (w.forgeHangs ? Effect.never : Effect.succeed("merged-commit")),
    addWorktree: () => Effect.die("unused"),
    removeWorktree: () => Effect.die("unused"),
    deleteLocalCopiesOfBranch: () => Effect.die("unused"),
    isClean: () => Effect.die("unused"),
    diffNames: () => Effect.die("unused"),
    mergeBase: () => Effect.die("unused"),
    mergeWithoutCommit: () => Effect.die("unused"),
    countCommitsApart: () => Effect.sync(() => w.commitsApart),
    moveOpenBranchForward: (repo, commit) =>
      Effect.gen(function* () {
        if (w.moveError !== undefined) return yield* w.moveError
        yield* Effect.yieldNow
        w.log.push(`moveOpenBranchForward ${repo} ${commit}`)
        w.commitsApart = { onlyInHead: 0, onlyInCommit: 0 }
      }),
    log: () => Effect.die("unused"),
    remoteHead: () => Effect.die("unused"),
  })

  const forge = Layer.succeed(ForgeApi, {
    provider: "gitea",
    getRepo: ({ name }) =>
      failing("getRepo")
        ? Effect.fail(new ForgeApiError({ operation: "getRepo", reason: "down", retryable: true }))
        : Effect.succeed(Option.fromNullishOr(w.forgeRepos.get(name))),
    createRepo: ({ name, private: isPrivate, defaultBranch }) =>
      failing("createRepo")
        ? Effect.fail(
            new ForgeApiError({ operation: "createRepo", reason: "down", retryable: true }),
          )
        : Effect.sync(() => {
            w.log.push(`createRepo ${name} private=${isPrivate} branch=${defaultBranch}`)
            w.created.push(name)
            const r = repoOf(name)
            w.forgeRepos.set(name, r)
            return r
          }),
    gitAuth: Effect.succeed({ username: "agent-os", password: Redacted.make("t") }),
    findPullRequestByBranch: () => Effect.die("unused"),
    openPullRequest: () => Effect.die("unused"),
    readPullRequestFacts: () => Effect.die("unused"),
    readLogsOfFailedChecks: () => Effect.die("unused"),
    squashMergePullRequest: () => Effect.die("unused"),
    closePullRequest: () => Effect.die("unused"),
    reopenPullRequest: () => Effect.die("unused"),
    rebasePullRequestBranchOnBase: () => Effect.die("unused"),
  })

  const connections = Layer.succeed(ForgeConnectionStore, {
    get: Effect.sync(() =>
      w.connected
        ? Option.some({
            connection: {
              provider: "gitea" as const,
              mode: "managed" as const,
              url: "http://forge",
              user: "agent-os",
              connectedAt: DateTime.makeUnsafe("2026-12-14T00:00:00Z"),
            },
            token: Redacted.make("t"),
          })
        : Option.none(),
    ),
    save: () => Effect.void,
    remove: Effect.void,
  })

  const store = Layer.succeed(ProjectRegistry, {
    save: (record) =>
      Effect.sync(() => {
        w.log.push(`save${record.forge.pushedAt ? " pushed" : record.forge.webUrl ? " web" : ""}`)
        w.records.set(record.id, record)
      }),
    forget: (id) =>
      w.records.delete(id) ? Effect.void : Effect.fail(new ProjectNotFound({ project: id })),
    setAppearance: (id, appearance) => {
      const record = w.records.get(id)
      if (record === undefined) return Effect.fail(new ProjectNotFound({ project: id }))
      w.records.set(id, { ...record, appearance })
      return Effect.void
    },
    list: Effect.sync(() =>
      [...w.records.values()].map((record) => ({
        _tag: w.dirs.has(record.repo) ? ("Ok" as const) : ("Missing" as const),
        record,
      })),
    ),
  })

  const layer = ProjectsLive.pipe(
    Layer.provide([git, forge, connections, store, IdGeneratorSeeded(7), BunServices.layer]),
  )
  return { w, layer, repoOf }
}

type World = ReturnType<typeof world>

const run = <A, E>(wd: World, f: (p: Projects["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.exit(Effect.flatMap(Projects, f)).pipe(Effect.provide(wd.layer)))

const init = (wd: World, input: Partial<InitInput> = {}) =>
  run(wd, (p) =>
    p.init({
      path: "/work/my app/src",
      name: undefined,
      forgeRepo: undefined,
      appearance: undefined,
      ...input,
    }),
  )

const errorOf = <A, E>(exit: Exit.Exit<A, E>) =>
  Exit.isFailure(exit) ? exit.cause.reasons.find((r) => r._tag === "Fail")?.error : undefined

describe("ProjectsLive.init: a new project (flow 3a)", () => {
  test("from a subfolder: record, private repo, remote, push, then done", async () => {
    const wd = world()
    const exit = await init(wd)
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(wd.w.log).toEqual([
      "save",
      "createRepo my-app private=true branch=main",
      "save web",
      "addRemote agent-os",
      "push agent-os refs/heads/main:refs/heads/main as agent-os",
      "save pushed",
    ])
    expect(wd.w.remotes.get("agent-os")).toBe("http://forge/agent-os/my-app.git")
    if (Exit.isSuccess(exit)) {
      expect(exit.value).toMatchObject({
        name: "my-app",
        path: "/work/my app",
        status: "ok",
        forge: { owner: "agent-os", name: "my-app", branch: "main" },
      })
      expect(exit.value.id).toMatch(/^prj_/)
      expect(exit.value.forge?.pushedAt).toBeDefined()
    }
  })

  test("not a repo, no commit, detached HEAD, no forge: an error and nothing written", async () => {
    const cases: Array<[World, string, Partial<InitInput>]> = [
      [world(), "NotAGitRepo", { path: "/elsewhere" }],
      [world({ head: false }), "NoCommits", {}],
      [world({ branch: null }), "DetachedHead", {}],
      [world({ forge: false }), "ForgeNotConnected", {}],
    ]
    for (const [wd, tag, input] of cases) {
      expect(errorOf(await init(wd, input))).toMatchObject({ _tag: tag })
      expect(wd.w.log).toEqual([])
    }
  })

  test("a plain folder from the GUI: init makes it a repository first, then adds it", async () => {
    const wd = world()
    const exit = await init(wd, {
      path: "/work/notes",
      makeRepositoryAndFirstCommitIfMissing: true,
    })
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(wd.w.log[0]).toBe("makeRepository /work/notes")
    expect(wd.w.log).toContain("save pushed")
    if (Exit.isSuccess(exit))
      expect(exit.value).toMatchObject({ name: "notes", path: "/work/notes" })
  })

  test("a plain folder inside another repository is refused, and nothing is written", async () => {
    const wd = world()
    const exit = await init(wd, {
      path: "/work/my app/src",
      makeRepositoryAndFirstCommitIfMissing: true,
    })
    expect(errorOf(exit)).toMatchObject({
      _tag: "FolderInsideRepository",
      repository: "/work/my app",
    })
    expect(wd.w.log).toEqual([])
  })

  test("folderUse says what init would do, and writes nothing", async () => {
    const useOf = async (folder: string, wd = world()) => {
      const exit = await run(wd, (projects) => projects.folderUse(folder))
      expect(wd.w.log).toEqual([])
      return Exit.isSuccess(exit) ? exit.value : String(exit)
    }
    expect(await useOf("/work/my app")).toEqual({
      _tag: "UsingTheRepository",
      repository: "/work/my app",
    })
    expect(await useOf("/work/my app/src")).toEqual({
      _tag: "InsideRepository",
      repository: "/work/my app",
    })
    expect(await useOf("/work/notes")).toEqual({ _tag: "MakingItARepository" })
    const holding = world()
    holding.w.repositoriesInside.push("code/shop")
    expect(await useOf("/work", holding)).toEqual({
      _tag: "HoldsRepositories",
      repositories: ["code/shop"],
    })
  })

  test("folderUse of a repository that is already a project names the project", async () => {
    const wd = world()
    expect(Exit.isSuccess(await init(wd))).toBe(true)
    const exit = await run(wd, (projects) => projects.folderUse("/work/my app"))
    expect(Exit.isSuccess(exit) ? exit.value : String(exit)).toEqual({
      _tag: "AlreadyAProject",
      projectName: "my-app",
    })
  })

  test("a repository picked through a symbolic link is added at its real path", async () => {
    const parent = await realpath(await mkdtemp(join(tmpdir(), "agent-os-projects-link-")))
    try {
      await mkdir(join(parent, "real", "shop"), { recursive: true })
      await symlink(join(parent, "real"), join(parent, "link"))
      const wd = world()
      wd.w.root = join(parent, "real", "shop")
      wd.w.linkToRoot = join(parent, "link", "shop")
      wd.w.dirs.add(wd.w.root)
      const exit = await init(wd, {
        path: join(parent, "link", "shop"),
        makeRepositoryAndFirstCommitIfMissing: true,
      })
      expect(Exit.isSuccess(exit) ? exit.value.path : String(exit)).toBe(wd.w.root)
    } finally {
      await rm(parent, { recursive: true, force: true })
    }
  })

  test("a repository with no commit from the GUI gets its first commit, then is added", async () => {
    const wd = world({ head: false })
    const exit = await init(wd, {
      path: "/work/my app",
      makeRepositoryAndFirstCommitIfMissing: true,
    })
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(wd.w.log[0]).toBe("makeRepository /work/my app")
  })

  test("a taken name: ForgeRepoNameTaken with the first free name, nothing written", async () => {
    const wd = world()
    wd.w.forgeRepos.set("my-app", wd.repoOf("my-app"))
    wd.w.forgeRepos.set("my-app-2", wd.repoOf("my-app-2"))
    expect(errorOf(await init(wd))).toEqual(
      expect.objectContaining({
        _tag: "ForgeRepoNameTaken",
        repo: "agent-os/my-app",
        webUrl: "http://forge/agent-os/my-app",
        suggested: "my-app-3",
      }),
    )
    expect(wd.w.log).toEqual([])
    // The CLI calls again with the name the user chose.
    expect(Exit.isSuccess(await init(wd, { name: "my-app-3" }))).toBe(true)
    expect(wd.w.created).toEqual(["my-app-3"])
  })

  test("--forge-repo: uses the existing repo, no create, still never forced", async () => {
    const wd = world()
    wd.w.forgeRepos.set("old", wd.repoOf("old"))
    const exit = await init(wd, { forgeRepo: "old" })
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(wd.w.created).toEqual([])
    expect(wd.w.pushes).toEqual(["refs/heads/main:refs/heads/main"])
  })

  test("an agent-os remote to another place: GitRemoteTaken, the remote is not changed", async () => {
    const wd = world()
    wd.w.remotes.set("agent-os", "https://elsewhere/x.git")
    expect(errorOf(await init(wd))).toMatchObject({ _tag: "GitRemoteTaken" })
    expect(wd.w.remotes.get("agent-os")).toBe("https://elsewhere/x.git")
    expect(wd.w.pushes).toEqual([])
  })
})

describe("ProjectsLive.init: again (flow 3b)", () => {
  for (const step of ["getRepo", "createRepo", "push"]) {
    test(`a failure at ${step}, then init again: done, one repo, same ID`, async () => {
      const wd = world()
      // getRepo: call 1 is the name check; call 2 is the step after the record is saved.
      wd.w.failAt.set(step, step === "getRepo" ? 2 : 1)
      expect(Exit.isFailure(await init(wd))).toBe(true)
      const firstId = [...wd.w.records.values()][0]?.id
      const again = await init(wd)
      expect(Exit.isSuccess(again)).toBe(true)
      if (Exit.isSuccess(again)) expect(again.value.id).toBe(firstId as ProjectId)
      expect(wd.w.created).toEqual(["my-app"])
      expect(wd.w.pushes).toEqual(["refs/heads/main:refs/heads/main"])
    })
  }

  test("the GUI's icon and color: saved in the first record; init again with a look sets it", async () => {
    const wd = world()
    await init(wd, { appearance: { icon: "shop", color: "blue" } })
    expect([...wd.w.records.values()].map((record) => record.appearance)).toEqual([
      { icon: "shop", color: "blue" },
    ])
    await init(wd, { appearance: { icon: "leaf", color: "green" } })
    expect([...wd.w.records.values()].map((record) => record.appearance)).toEqual([
      { icon: "leaf", color: "green" },
    ])
  })

  test("a finished project: returned as it is, no forge or git calls", async () => {
    const wd = world()
    await init(wd)
    wd.w.log.length = 0
    const again = await init(wd)
    expect(Exit.isSuccess(again)).toBe(true)
    expect(wd.w.log).toEqual([])
  })

  test("after forget: the record is gone; init --forge-repo adopts the forge repo", async () => {
    const wd = world()
    const first = await init(wd)
    const id = Exit.isSuccess(first) ? first.value.id : ("" as ProjectId)
    await run(wd, (p) => p.forget(id))
    expect(wd.w.records.size).toBe(0)
    expect(errorOf(await init(wd))).toMatchObject({ _tag: "ForgeRepoNameTaken" })
    // The seeded IdGenerator restarts with each run, so the new ID is not checked here.
    const again = await init(wd, { forgeRepo: "my-app" })
    expect(Exit.isSuccess(again)).toBe(true)
    expect([...wd.w.records.values()].map((r) => r.forge.name)).toEqual(["my-app"])
    expect(wd.w.created).toEqual(["my-app"])
  })

  test("a moved clone: found by its agent-os remote, the record gets the new path", async () => {
    const wd = world()
    const first = await init(wd)
    const id = Exit.isSuccess(first) ? first.value.id : ("" as ProjectId)
    wd.w.dirs.delete("/work/my app")
    wd.w.root = "/work/moved"
    wd.w.dirs.add("/work/moved")
    wd.w.log.length = 0
    const again = await init(wd, { path: "/work/moved" })
    expect(Exit.isSuccess(again) && [again.value.id, again.value.path]).toEqual([id, "/work/moved"])
    expect(wd.w.records.get(id)?.repo).toBe("/work/moved")
    expect(wd.w.log).toEqual(["save pushed"])
  })

  test("another --name or --forge-repo: ProjectAlreadyInitialized", async () => {
    const wd = world()
    await init(wd)
    expect(errorOf(await init(wd, { name: "other" }))).toMatchObject({
      _tag: "ProjectAlreadyInitialized",
      projectName: "my-app",
      forgeRepo: "agent-os/my-app",
    })
    expect(errorOf(await init(wd, { forgeRepo: "other" }))).toMatchObject({
      _tag: "ProjectAlreadyInitialized",
    })
    expect(Exit.isSuccess(await init(wd, { name: "my app" }))).toBe(true)
  })
})

describe("ProjectsLive: list, get, forget (flow 3c)", () => {
  const projectWithFolder = async (
    folder: Partial<Pick<World["w"], "branch" | "commitsApart" | "moveError" | "forgeHangs">>,
  ): Promise<{ wd: World; id: ProjectId }> => {
    const wd = world()
    const made = await init(wd)
    if (!Exit.isSuccess(made)) throw new Error("init failed")
    Object.assign(wd.w, folder, { log: [] })
    return { wd, id: made.value.id }
  }

  const otherFolders: Array<[Parameters<typeof projectWithFolder>[0], MergedCodeStatus]> = [
    [{ commitsApart: { onlyInHead: 1, onlyInCommit: 0 } }, { _tag: "InFolder" }],
    [
      { commitsApart: { onlyInHead: 1, onlyInCommit: 2 } },
      {
        _tag: "FolderHasItsOwnCommits",
        missingCommitCount: 2,
        mergedCodeBranch: "agent-os/main",
      },
    ],
    [
      { branch: "idea", commitsApart: { onlyInHead: 0, onlyInCommit: 2 } },
      {
        _tag: "AnotherBranchIsOpen",
        missingCommitCount: 2,
        baseBranch: "main",
        openBranch: "idea",
      },
    ],
    [
      { branch: null, commitsApart: { onlyInHead: 0, onlyInCommit: 2 } },
      { _tag: "AnotherBranchIsOpen", missingCommitCount: 2, baseBranch: "main" },
    ],
  ]

  test("getMergedCode moves a folder that only misses commits, once for two asks at the same time", async () => {
    const { wd, id } = await projectWithFolder({
      commitsApart: { onlyInHead: 0, onlyInCommit: 2 },
    })
    const statuses = await run(wd, (projects) =>
      Effect.all([projects.getMergedCode(id), projects.getMergedCode(id)], {
        concurrency: "unbounded",
      }),
    )
    expect(statuses).toEqual(Exit.succeed([{ _tag: "InFolder" }, { _tag: "InFolder" }]))
    expect(wd.w.log).toEqual(["moveOpenBranchForward /work/my app merged-commit"])
  })

  test.each([
    new FilesInTheWay({ files: ["a.txt"], reason: "a.txt is in the way" }),
    new GitError({ command: "git merge", exitCode: 128, stderr: "a.txt is in the way" }),
  ])("getMergedCode says why git did not move the folder ($_tag)", async (moveError) => {
    const { wd, id } = await projectWithFolder({
      commitsApart: { onlyInHead: 0, onlyInCommit: 2 },
      moveError,
    })
    expect(await run(wd, (projects) => projects.getMergedCode(id))).toEqual(
      Exit.succeed({
        _tag: "GitDidNotMoveFolder",
        missingCommitCount: 2,
        reason: "a.txt is in the way",
      }),
    )
  })

  test("getMergedCode does not wait forever for a forge that hangs", async () => {
    const { wd, id } = await projectWithFolder({ forgeHangs: true })
    const result = await run(wd, (projects) =>
      Effect.gen(function* () {
        const getting = yield* Effect.forkChild(projects.getMergedCode(id))
        yield* TestClock.adjust("2 minutes")
        return yield* Fiber.join(getting)
      }).pipe(Effect.provide(TestClock.layer())),
    )
    expect(errorOf(result)).toMatchObject({ _tag: "GitError", command: "git fetch" })
  })

  test.each(otherFolders)(
    "getMergedCode leaves any other folder as it is (%j)",
    async (folder, status) => {
      const { wd, id } = await projectWithFolder(folder)
      expect(await run(wd, (projects) => projects.getMergedCode(id))).toEqual(Exit.succeed(status))
      expect(wd.w.log).toEqual([])
    },
  )

  test("list shows ok and missing projects; get and forget find by ID", async () => {
    const wd = world()
    const first = await init(wd)
    const id = Exit.isSuccess(first) ? first.value.id : ("" as ProjectId)
    const gone = "prj_01JF000000000000000000000Z" as ProjectId
    const record = wd.w.records.get(id)
    if (record !== undefined) wd.w.records.set(gone, { ...record, id: gone, repo: "/moved/repo" })
    const list = await run(wd, (p) => p.list)
    expect(Exit.isSuccess(list) && list.value.map((p) => [p.id, p.status])).toEqual([
      [id, "ok"],
      [gone, "missing"],
    ])
    expect(Exit.isSuccess(await run(wd, (p) => p.get(id)))).toBe(true)
    const unknown = "prj_01JF000000000000000000000Y" as ProjectId
    expect(errorOf(await run(wd, (p) => p.get(unknown)))).toMatchObject({ _tag: "ProjectNotFound" })
    expect(errorOf(await run(wd, (p) => p.forget(unknown)))).toMatchObject({
      _tag: "ProjectNotFound",
    })
  })
})

describe("forgeRepoName", () => {
  test("examples", () => {
    expect(forgeRepoName("my app")).toBe("my-app")
    expect(forgeRepoName("..Ünïcode repo!!.git")).toBe("Unicode-repo")
    expect(forgeRepoName("---")).toBe("project")
    expect(forgeRepoName("a".repeat(150))).toHaveLength(100)
  })

  test("always a name the forge accepts, and stable", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (raw) => {
        const name = forgeRepoName(raw)
        expect(name).toMatch(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/)
        expect(name).not.toMatch(/[-.]$|\.git$/i)
        expect(forgeRepoName(name)).toBe(name)
      }),
    )
  })
})
