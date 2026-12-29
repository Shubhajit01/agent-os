import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type Actor,
  type AgentUpdate,
  type AgentWork,
  DEFAULT_SETTINGS,
  type DeviceId,
  type HistoryEntry,
  MERGE_CONFLICT_DETAILS,
  ProjectCommand,
  type ProjectCommands,
  type ProjectId,
  type RepoPath,
  type RequirementId,
  type RequirementText,
  type RequirementVersion,
  type RunOutcome,
  type SessionModelRequest,
  type Task,
  type TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import {
  DateTime,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Redacted,
  Schedule,
  Stream,
} from "effect"
import { AgentRuntime, Agents, RunLog, type UsageRecorder } from "../../agent/index.ts"
import { DeviceGuard, DeviceIdentity, Home, WriteOutsideAllowed } from "../../device/index.ts"
import { ForgeApi } from "../../forge/index.ts"
import { GitCli } from "../../git/index.ts"
import { Permissions } from "../../permission/index.ts"
import { CommandsOfProjects, ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { Spending } from "../../spending/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"
import type { CommandsOfAttempt } from "./commandsPrompt.ts"
import {
  attemptPrompt,
  earlierWorkOf,
  isConventional,
  lastReworkRequest,
  outsideFootprint,
  pullRequestTextOf,
  TaskRunnerLive,
} from "./TaskRunnerLive.ts"
import { makeTaskWorktreesLive } from "./TaskWorktreesLive.ts"

const P = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const R = "req_01ARZ3NDEKTSV4RRFFQ69G5FAV" as RequirementId
const T = (n: number) => `tsk_01ARZ3NDEKTSV4RRFFQ69G5FA${n}` as TaskId
const DEVICE = "dmn_01ARZ3NDEKTSV4RRFFQ69G5FAV" as DeviceId
const me: Actor = { kind: "daemon", id: DEVICE }

let dir: string
let home: string
let bare: string
let clone: string

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
}
const sh = (cwd: string, ...args: Array<string>) =>
  execFileSync("git", args, { cwd, env: gitEnv }).toString().trim()

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "runner-")))
  home = join(dir, "home")
  await mkdir(home)
  const seed = join(dir, "seed")
  await mkdir(seed)
  sh(seed, "init", "-q", "-b", "main")
  await writeFile(join(seed, "README.md"), "app")
  sh(seed, "add", "README.md")
  sh(seed, "commit", "-q", "-m", "chore: start")
  bare = join(dir, "forge.git")
  sh(dir, "clone", "-q", "--bare", seed, bare)
  clone = join(dir, "clone")
  sh(dir, "clone", "-q", seed, clone)
})
afterEach(() => rm(dir, { recursive: true, force: true }))

/** What the fake agent does in its work tree for one turn: its git work, then its answer. */
type Behaviour = (cwd: string, prompt: string) => Effect.Effect<RunOutcome>

const met = (outcome: RunOutcome["outcome"] = "changed"): RunOutcome => ({
  outcome,
  summary: "did it",
  criteria: [{ met: true, evidence: "tested" }],
  pullRequestTitle: "feat: do it",
})

/** Writes files, as an agent does: no commit and no push. */
const work =
  (files: ReadonlyArray<string>): ((cwd: string) => Effect.Effect<RunOutcome>) =>
  (cwd) =>
    Effect.sync(() => {
      for (const f of files) {
        execFileSync("mkdir", ["-p", join(cwd, f, "..")])
        execFileSync("sh", ["-c", `echo x > '${join(cwd, f)}'`])
      }
      return met()
    })

const setUp = (
  behaviour: Behaviour,
  log: Array<AgentUpdate>,
  heartbeatSeconds = 60,
  runs: Array<AgentWork> = [],
  modelRequests: Array<SessionModelRequest | undefined> = [],
  confirmedCommands?: ProjectCommands,
) =>
  TaskRunnerLive.pipe(
    Layer.provide(
      makeTaskWorktreesLive({ credentialHelper: () => ["true"] }).pipe(
        Layer.provide(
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
                    url: "http://127.0.0.1:1",
                    owner: "o",
                    name: "app",
                    branch: "main",
                    cloneUrl: bare,
                  },
                },
              },
            ]),
          }),
        ),
        Layer.provide(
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
        ),
      ),
    ),
    Layer.provideMerge(ProjectStateStoreSqlite),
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
      Layer.succeed(Agents, {
        add: () => Effect.die("unused"),
        list: Effect.die("unused"),
        get: () => Effect.die("unused"),
        remove: () => Effect.die("unused"),
        changeModelSettings: () => Effect.die("unused"),
        modelOffer: () => Effect.die("unused"),
        planLimits: () => Effect.die("unused"),
        savedFacts: () => Effect.die("unused"),
        default: Effect.succeed({
          id: "agt_1",
          name: "fake",
          launch: { _tag: "Acp", command: "fake", args: [] },
          addedAt: DateTime.makeUnsafe(0),
          isDefault: true,
          modelSettings: { modelChoice: { _tag: "Auto" }, effortLimit: { _tag: "NoLimit" } },
        } as never),
      }),
      Layer.succeed(AgentRuntime, {
        signInState: () => Effect.die("not used"),
        signIn: () => Effect.die("not used"),
        handshake: () => Effect.die("unused"),
        open: (input) =>
          (input.answerToolCall === undefined
            ? Effect.die("the task runner opened a session with no answerer")
            : Effect.sync(() => {
                modelRequests.push(input.model)
                usageRecorders.push(input.recordUsage)
              })
          ).pipe(
            Effect.as({
              sessionId: "s",
              conversation: "New",
              prompt: (prompt) =>
                Stream.unwrap(
                  Effect.map(behaviour(input.cwd, prompt), (answer) =>
                    Stream.fromIterable<AgentUpdate>([
                      { _tag: "Message", text: "working" },
                      { _tag: "TurnEnded", stopReason: "end_turn", result: JSON.stringify(answer) },
                    ]),
                  ),
                ),
            }),
          ),
      }),
      Layer.mock(CommandsOfProjects)({
        confirmedCommandsOf: () => Effect.succeed(Option.fromUndefinedOr(confirmedCommands)),
      }),
      Layer.mock(Spending)({
        recorderForNewRun: ({ work }) =>
          Effect.sync(() => {
            runs.push(work)
            return () => Effect.void
          }),
      }),
      Layer.succeed(Permissions, {
        answererForAttempt: () => Effect.succeed(() => Effect.succeed({ _tag: "Allowed" })),
        overview: () => Effect.die("unused"),
        answer: () => Effect.die("unused"),
        revoke: () => Effect.die("unused"),
        autonomyOf: () => Effect.die("unused"),
        setAutonomy: () => Effect.die("unused"),
      }),
      Layer.succeed(RunLog, {
        write: (_p, _t, _a, u) => Effect.sync(() => void log.push(u)),
        finish: () => Effect.void,
        linesSoFar: () => Effect.succeed([]),
        follow: () => Stream.empty,
        attempts: () => Effect.succeed([]),
        prune: () => Effect.succeed(0),
      }),
      Layer.succeed(Settings, {
        get: Effect.succeed({
          ...DEFAULT_SETTINGS,
          "execution.heartbeatSeconds": heartbeatSeconds,
        }),
        set: () => Effect.die("unused"),
      }),
      Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "test", createdAt: new Date(0) }),
      Layer.succeed(Home, {
        root: home,
        socketPath: join(home, "daemon.sock"),
        pidPath: join(home, "daemon.pid"),
        logPath: join(home, "daemon.log"),
      }),
      makeStateDatabaseForTests(),
    ]),
    Layer.provide(BunServices.layer),
  )

/** The `recordUsage` of each session that the runner opened, for a test that makes the agent report usage. */
const usageRecorders: Array<UsageRecorder> = []

const spec = (writes: ReadonlyArray<string>) => ({
  title: "Add it",
  instructions: "Add the thing.",
  acceptanceCriteria: ["works"],
  provides: [],
  needs: [],
  uses: [],
  alters: [],
  writes: writes as ReadonlyArray<RepoPath>,
})

/** Tasks 1..n planned with these footprints; task 1 claimed; then `body`. */
const run = <A, E>(
  behaviour: Behaviour,
  footprints: ReadonlyArray<ReadonlyArray<string>>,
  body: (runner: TaskRunner["Service"], store: ProjectStateStore["Service"]) => Effect.Effect<A, E>,
  heartbeatSeconds?: number,
  confirmedCommands?: ProjectCommands,
) => {
  const log: Array<AgentUpdate> = []
  const runs: Array<AgentWork> = []
  const modelRequests: Array<SessionModelRequest | undefined> = []
  return Effect.runPromiseExit(
    Effect.gen(function* () {
      const store = yield* ProjectStateStore
      const apply = (c: Parameters<typeof store.applyChange>[1]) => store.applyChange(P, c, me)
      yield* apply({
        type: "requirement.created",
        payload: { requirement: R, text: "x" as RequirementText },
      })
      yield* apply({
        type: "requirement.shaped",
        payload: {
          requirement: R,
          structured: { goal: "g", acceptanceCriteria: [], constraints: [], outOfScope: [] },
        },
      })
      yield* apply({ type: "requirement.locked", payload: { requirement: R } })
      for (const [i, w] of footprints.entries()) {
        yield* apply({
          type: "task.planned",
          payload: {
            task: T(i + 1),
            requirement: R,
            version: 1 as RequirementVersion,
            spec: spec(w),
          },
        })
      }
      yield* store.claim(P, T(1), "10 minutes")
      return { value: yield* body(yield* TaskRunner, store), log, runs, modelRequests }
    }).pipe(
      Effect.provide(
        setUp(behaviour, log, heartbeatSeconds, runs, modelRequests, confirmedCommands),
      ),
    ),
  )
}

const isRepair = (prompt: string) => prompt.includes("Correct only this problem")

const outcomeOf = async (behaviour: Behaviour, footprints = [["src/"]]) => {
  const exit = await run(behaviour, footprints, (runner, store) =>
    Effect.flatMap(store.task(P, T(1)), (t) => runner.runAttempt(P, t)),
  )
  if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
  return exit.value.value as AttemptOutcome
}

describe("TaskRunnerLive", () => {
  test("the runner commits and pushes the work: Verified at the forge's head; the run logs; the work tree goes", async () => {
    const exit = await run(work(["src/a.ts"]), [["src/"]], (runner, store) =>
      Effect.gen(function* () {
        const outcome = yield* runner.runAttempt(P, yield* store.task(P, T(1)))
        return { outcome, task: yield* store.task(P, T(1)) }
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    const { outcome, task } = exit.value.value
    expect(outcome).toEqual({
      _tag: "Verified",
      branch: `agent-os/${T(1)}`,
      head: sh(bare, "rev-parse", `agent-os/${T(1)}`),
      pullRequest: {
        title: "feat: do it",
        body: "did it\n\nAcceptance criteria:\n- [x] works: tested",
      },
    })
    expect(task.status).toBe("running")
    expect(exit.value.runs).toEqual([
      { _tag: "TaskAttempt", requirement: R, task: T(1), attempt: 1 },
    ])
    expect(exit.value.modelRequests).toEqual([
      { model: { _tag: "Tier", tier: "everyday" }, effortLimit: { _tag: "NoLimit" } },
    ])
    expect(exit.value.log.map((u) => u._tag)).toEqual(["Message", "TurnEnded"])
    expect(await stat(join(home, "work", P, T(1))).catch(() => "gone")).toBe("gone")
  })

  test("the requirement's own effort limit replaces the agent's limit for its task attempts", async () => {
    const exit = await run(work(["src/a.ts"]), [["src/"]], (runner, store) =>
      Effect.gen(function* () {
        yield* store.applyChange(
          P,
          {
            type: "requirement.effortLimit.changed",
            payload: { requirement: R, effortLimit: { _tag: "UpTo", effort: "high" } },
          },
          me,
        )
        return yield* runner.runAttempt(P, yield* store.task(P, T(1)))
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.modelRequests).toEqual([
      { model: { _tag: "Tier", tier: "everyday" }, effortLimit: { _tag: "UpTo", effort: "high" } },
    ])
  })

  test("the requirement's own model replaces the agent's model for its task attempts", async () => {
    const exit = await run(work(["src/a.ts"]), [["src/"]], (runner, store) =>
      Effect.gen(function* () {
        yield* store.applyChange(
          P,
          {
            type: "requirement.modelChoice.changed",
            payload: { requirement: R, modelChoice: { _tag: "OneModel", model: "opus" } },
          },
          me,
        )
        return yield* runner.runAttempt(P, yield* store.task(P, T(1)))
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.modelRequests).toEqual([
      { model: { _tag: "OneModel", model: "opus" }, effortLimit: { _tag: "NoLimit" } },
    ])
  })

  // One test for each check: each attempt runs git many times, and on a 2-core CI runner a
  // test with all of them went over the 5 second limit.
  test("a commit that the agent made in spite of the prompt is pushed too", async () => {
    const commitsItself: Behaviour = (cwd) =>
      Effect.tap(work(["src/a.ts"])(cwd), () =>
        Effect.sync(() => {
          sh(cwd, "add", "-A")
          sh(cwd, "commit", "-q", "-m", "stuff")
        }),
      )
    expect(await outcomeOf(commitsItself)).toMatchObject({ _tag: "Verified" })
    expect(sh(bare, "log", "-1", "--format=%s", `agent-os/${T(1)}`)).toBe("stuff")
  })

  test("check: changed with no changed file fails", async () => {
    expect(await outcomeOf(() => Effect.succeed(met()))).toMatchObject({
      reason: "the answer says changed, but no file changed",
    })
  })

  const titleAfter = (pullRequestTitle: string | undefined) =>
    outcomeOf((cwd) =>
      Effect.map(work(["src/e.ts"])(cwd), ({ pullRequestTitle: _, ...answer }) =>
        pullRequestTitle === undefined ? answer : { ...answer, pullRequestTitle },
      ),
    )

  test("a title that is not Conventional Commits becomes the title of the task", async () => {
    expect(await titleAfter("stuff")).toMatchObject({ pullRequest: { title: "chore: Add it" } })
  })

  test("no title becomes the title of the task", async () => {
    expect(await titleAfter(undefined)).toMatchObject({ pullRequest: { title: "chore: Add it" } })
  })

  test("check: a merge conflict that the agent did not resolve fails", async () => {
    const leavesConflict: Behaviour = (cwd, prompt) =>
      Effect.promise(async () => {
        if (isRepair(prompt)) return met()
        const other = join(dir, "other")
        sh(dir, "clone", "-q", bare, other)
        await writeFile(join(other, "README.md"), "theirs")
        sh(other, "commit", "-q", "-am", "docs: theirs")
        sh(other, "push", "-q", "origin", "main")
        await writeFile(join(cwd, "README.md"), "ours")
        sh(cwd, "commit", "-q", "-am", "docs: ours")
        sh(cwd, "fetch", "-q", bare, "main")
        expect(() => sh(cwd, "merge", "--no-commit", "FETCH_HEAD")).toThrow()
        return met()
      })
    expect(await outcomeOf(leavesConflict, [["README.md"]])).toEqual({
      _tag: "Failed",
      reason: "The merge conflict is not resolved in README.md",
    })
  })

  test("check: a git repository inside the work tree fails the attempt, not the project", async () => {
    const nested: Behaviour = (cwd) =>
      Effect.tap(work(["src/a.ts", "src/app/b.ts"])(cwd), () =>
        Effect.sync(() => sh(join(cwd, "src/app"), "init", "-q")),
      )
    expect(await outcomeOf(nested)).toMatchObject({
      _tag: "Failed",
      reason: expect.stringContaining("src/app"),
    })
  })

  test("the pull request says which files are not in it, because they look like secrets", async () => {
    const outcome = await outcomeOf(work(["src/a.ts", "src/test/server.key"]))
    expect(outcome).toMatchObject({
      pullRequest: { body: expect.stringContaining("look like secrets: src/test/server.key") },
    })
  })

  test("the work of an agent that gave up is on the branch for the next attempt", async () => {
    const giveUp: Behaviour = (cwd) =>
      Effect.map(work(["src/half.ts"])(cwd), () => ({ ...met("failed"), summary: "too hard" }))
    expect(await outcomeOf(giveUp)).toMatchObject({ reason: "the agent gave up: too hard" })
    expect(sh(bare, "ls-tree", "-r", "--name-only", `agent-os/${T(1)}`)).toContain("src/half.ts")
  })

  test("check: a criterion not met fails", async () => {
    const unmet: Behaviour = (cwd) =>
      Effect.map(work(["src/d.ts"])(cwd), (a) => ({
        ...a,
        criteria: [{ met: false, evidence: "test fails" }],
      }))
    expect(await outcomeOf(unmet)).toMatchObject({
      reason: expect.stringContaining("criteria not met: works (test fails)"),
    })
  })

  test("check: an agent that gives up fails", async () => {
    const giveUp: Behaviour = () => Effect.succeed({ ...met("failed"), summary: "too hard" })
    expect(await outcomeOf(giveUp)).toMatchObject({ reason: "the agent gave up: too hard" })
  })

  test("no-change: NoChange with an empty diff; Failed when files changed", async () => {
    expect(await outcomeOf(() => Effect.succeed(met("no-change")))).toEqual({
      _tag: "NoChange",
      reason: "did it",
    })
    const lies: Behaviour = (cwd) => Effect.map(work(["src/a.ts"])(cwd), () => met("no-change"))
    expect(await outcomeOf(lies)).toMatchObject({ reason: expect.stringContaining("no change") })
  })

  test("an extra path that no task in flight holds grows the footprint (D11)", async () => {
    const exit = await run(
      work(["src/a.ts", "docs/a.md", "package.json"]),
      [["src/"]],
      (runner, store) =>
        Effect.gen(function* () {
          const outcome = yield* runner.runAttempt(P, yield* store.task(P, T(1)))
          return { outcome, writes: (yield* store.task(P, T(1))).spec.writes }
        }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.value.outcome._tag).toBe("Verified")
    expect(exit.value.value.writes).toEqual(["src/" as RepoPath, "docs/a.md" as RepoPath])
  })

  test("an extra path that a task in flight writes: Conflict; the footprint stays", async () => {
    const exit = await run(
      work(["src/a.ts", "docs/a.md"]),
      [["src/"], ["docs/"]],
      (runner, store) =>
        Effect.gen(function* () {
          yield* store.claim(P, T(2), "10 minutes")
          const outcome = yield* runner.runAttempt(P, yield* store.task(P, T(1)))
          return { outcome, writes: (yield* store.task(P, T(1))).spec.writes }
        }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.value).toEqual({
      outcome: { _tag: "Conflict", paths: ["docs/a.md" as RepoPath] },
      writes: ["src/" as RepoPath],
    })
  })

  test("a lost claim stops the turn with ClaimLost; the work tree still goes", async () => {
    const slow: Behaviour = () => Effect.andThen(Effect.sleep("5 seconds"), Effect.succeed(met()))
    const started = Date.now()
    const exit = await run(
      slow,
      [["src/"]],
      (runner, store) =>
        Effect.gen(function* () {
          const fiber = yield* Effect.forkChild(runner.runAttempt(P, yield* store.task(P, T(1))))
          const running = yield* store.task(P, T(1)).pipe(
            Effect.map((task) => task.status),
            Effect.repeat({
              until: (status) => status === "running",
              schedule: Schedule.spaced("10 millis"),
            }),
            Effect.timeout("2 seconds"),
          )
          yield* store.applyChange(
            P,
            { type: "task.released", payload: { task: T(1), note: "x" } },
            me,
          )
          return { running, end: yield* Effect.exit(Fiber.join(fiber)) }
        }),
      0.05,
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.value.running).toBe("running")
    expect(String(exit.value.value.end)).toContain("ClaimLost")
    expect(Date.now() - started).toBeLessThan(3000)
    expect(await stat(join(home, "work", P, T(1))).catch(() => "gone")).toBe("gone")
    expect(sh(bare, "branch", "--list", "agent-os/*")).toBe("")
  })
})

describe("TaskRunnerLive: a task sent back for a conflict", () => {
  const moveBaseBranchOnTheForge = (file: string) =>
    Effect.sync(() => {
      const other = join(dir, "other")
      sh(dir, "clone", "-q", bare, other)
      execFileSync("sh", ["-c", `mkdir -p '${other}/src' && echo moved > '${join(other, file)}'`])
      sh(other, "add", "-A")
      sh(other, "commit", "-q", "-m", "docs: move main on")
      sh(other, "push", "-q", "origin", "main")
    })

  /** A first attempt that writes `src/a.ts`, then main moves in `file`, then the rework. */
  const reworkAfterMainMoved = async (file: string, confirmedCommands?: ProjectCommands) => {
    const prompts: Array<string> = []
    const firstWorkThenResolve: Behaviour = (cwd, prompt) => {
      prompts.push(prompt)
      return prompt.includes("went back to you")
        ? Effect.promise(async () => {
            await writeFile(join(cwd, "src/a.ts"), "resolved")
            return met()
          })
        : work(["src/a.ts"])(cwd)
    }
    const exit = await run(
      firstWorkThenResolve,
      [["src/"]],
      (runner, store) =>
        Effect.gen(function* () {
          const apply = (change: Parameters<typeof store.applyChange>[1]) =>
            store.applyChange(P, change, me)
          yield* runner.runAttempt(P, yield* store.task(P, T(1)))
          yield* apply({
            type: "task.verified",
            payload: { task: T(1), pullRequest: { title: "feat(app): add it", body: "" } },
          })
          yield* apply({ type: "pr.linked", payload: { task: T(1), pr: 1, url: "http://forge/1" } })
          yield* apply({
            type: "task.rework.needed",
            payload: { task: T(1), reason: "conflict", details: MERGE_CONFLICT_DETAILS },
          })
          yield* moveBaseBranchOnTheForge(file)
          yield* store.claim(P, T(1), "10 minutes")
          const outcome = yield* runner.runAttempt(P, yield* store.task(P, T(1)))
          return { outcome, task: yield* store.task(P, T(1)) }
        }),
      undefined,
      confirmedCommands,
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    return { ...exit.value.value, prompts, runs: exit.value.runs }
  }

  test("after an attempt stopped in the repair, the next one runs an agent, not only the merge", async () => {
    const prompts: Array<string> = []
    const stopsInTheRepair: Behaviour = (cwd, prompt) => {
      prompts.push(prompt)
      if (isRepair(prompt)) {
        return Effect.andThen(
          Effect.promise(() => writeFile(join(cwd, "src/a.ts"), "half done")),
          Effect.die("the agent stopped"),
        )
      }
      if (!prompt.includes("went back to you")) return work(["src/a.ts"])(cwd)
      return Effect.promise(async () => {
        await writeFile(join(cwd, "src/a.ts"), "resolved")
        return prompts.length === 2 ? { ...met(), criteria: [] } : met()
      })
    }
    const exit = await run(stopsInTheRepair, [["src/"]], (runner, store) =>
      Effect.gen(function* () {
        const apply = (change: Parameters<typeof store.applyChange>[1]) =>
          store.applyChange(P, change, me)
        yield* runner.runAttempt(P, yield* store.task(P, T(1)))
        yield* apply({
          type: "task.verified",
          payload: { task: T(1), pullRequest: { title: "feat(app): add it", body: "" } },
        })
        yield* apply({ type: "pr.linked", payload: { task: T(1), pr: 1, url: "http://forge/1" } })
        yield* apply({
          type: "task.rework.needed",
          payload: { task: T(1), reason: "conflict", details: MERGE_CONFLICT_DETAILS },
        })
        yield* moveBaseBranchOnTheForge("src/a.ts")
        yield* store.claim(P, T(1), "10 minutes")
        yield* Effect.exit(runner.runAttempt(P, yield* store.task(P, T(1))))
        yield* apply({ type: "task.released", payload: { task: T(1), note: "stopped" } })
        yield* store.claim(P, T(1), "10 minutes")
        yield* runner.runAttempt(P, yield* store.task(P, T(1)))
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(prompts).toHaveLength(4)
    expect(prompts[3]).toContain("main is merged into your branch.")
    expect(prompts[3]).toContain("stopped before its end")
  })

  const headOfTaskBranch = () => sh(bare, "rev-parse", `agent-os/${T(1)}`)

  test("with no file in conflict, Agent OS commits the merge and no agent runs", async () => {
    const { outcome, prompts, runs } = await reworkAfterMainMoved("README.md")
    expect(prompts).toHaveLength(1)
    expect(runs).toHaveLength(1)
    expect(outcome).toEqual({
      _tag: "Verified",
      branch: `agent-os/${T(1)}`,
      head: headOfTaskBranch(),
      pullRequest: { title: "feat(app): add it", body: "" },
    })
    expect(sh(bare, "log", "-1", "--format=%s", `agent-os/${T(1)}`)).toBe("chore: merge main")
    expect(sh(bare, "merge-base", "main", `agent-os/${T(1)}`)).toBe(sh(bare, "rev-parse", "main"))
  })

  test("with no file in conflict, but a check that the merge broke, an agent gets the failure", async () => {
    const { outcome, prompts } = await reworkAfterMainMoved("README.md", {
      install: ProjectCommand.make("true"),
      checks: [
        ProjectCommand.make("echo README moved; ! grep moved README.md || grep resolved src/a.ts"),
      ],
    })
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain("main is merged into your branch.")
    expect(prompts[1]).toContain("Agent OS ran the checks after the merge, and they failed.")
    expect(prompts[1]).toContain("README moved")
    expect(outcome).toMatchObject({ _tag: "Verified", head: headOfTaskBranch() })
  })

  test("with a file in conflict, no install runs before the agent", async () => {
    const { prompts } = await reworkAfterMainMoved("src/a.ts", {
      install: ProjectCommand.make("true"),
      checks: [],
    })
    expect(prompts[1]).toContain("After you resolve the conflict, run `true`.")
  })

  test("with a file in conflict, the agent gets the merge started and the name of the file", async () => {
    const { outcome, task, prompts } = await reworkAfterMainMoved("src/a.ts")
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain("This task went back to you (round 1 of 3).")
    expect(prompts[1]).toContain("Resolve the conflict in these files: src/a.ts")
    expect(outcome).toMatchObject({ _tag: "Verified", head: headOfTaskBranch() })
    expect(sh(bare, "show", `agent-os/${T(1)}:src/a.ts`)).toBe("resolved")
    expect(task.spec.writes).toEqual(["src/" as RepoPath])
  })
})

describe("TaskRunnerLive: a small mistake goes back to the agent once", () => {
  /** The attempt with an agent that makes `mistake` first, then does `repair`. */
  const attemptWithRepair = async (mistake: Behaviour, repair: Behaviour) => {
    const prompts: Array<string> = []
    const exit = await run(
      (cwd, prompt) => {
        prompts.push(prompt)
        return isRepair(prompt) ? repair(cwd, prompt) : mistake(cwd, prompt)
      },
      [["src/"]],
      (runner, store) => Effect.flatMap(store.task(P, T(1)), (task) => runner.runAttempt(P, task)),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    return { outcome: exit.value.value, prompts, sessions: exit.value.runs.length }
  }
  const answers =
    (answer: Partial<RunOutcome>): Behaviour =>
    () =>
      Effect.succeed({ ...met(), ...answer })

  test("an answer that is not a run outcome: the same session gives it again", async () => {
    const { outcome, prompts, sessions } = await attemptWithRepair(
      (cwd) => Effect.map(work(["src/a.ts"])(cwd), () => ({}) as RunOutcome),
      answers({}),
    )
    expect(outcome).toMatchObject({ _tag: "Verified" })
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain("the answer is not a run outcome")
    expect(sessions).toBe(1)
  })

  test("the pull request names each criterion of the task with the agent's evidence", () => {
    const answer = {
      ...met(),
      criteria: [
        { met: true, evidence: "login.test.ts passes" },
        { met: true, evidence: "the README has it" },
      ],
    }
    expect(
      pullRequestTextOf("feat: do it", ["Users log in", "It is documented"], answer, []),
    ).toEqual({
      title: "feat: do it",
      body: [
        "did it",
        "",
        "Acceptance criteria:",
        "- [x] Users log in: login.test.ts passes",
        "- [x] It is documented: the README has it",
      ].join("\n"),
    })
  })

  test("too few criteria lines: the repaired answer is in the pull request", async () => {
    const { outcome, prompts } = await attemptWithRepair(
      (cwd) => Effect.map(work(["src/a.ts"])(cwd), (answer) => ({ ...answer, criteria: [] })),
      answers({ summary: "counted again" }),
    )
    expect(outcome).toMatchObject({
      _tag: "Verified",
      pullRequest: { body: expect.stringContaining("counted again") },
    })
    expect(prompts[1]).toContain("the answer has 0 criteria lines, the task has 1")
  })

  test("a git repository in the work tree: the agent removes it, and the work is pushed", async () => {
    const { outcome } = await attemptWithRepair(
      (cwd) =>
        Effect.tap(work(["src/app/b.ts"])(cwd), () =>
          Effect.sync(() => sh(join(cwd, "src/app"), "init", "-q")),
        ),
      (cwd) =>
        Effect.promise(() => rm(join(cwd, "src/app/.git"), { recursive: true })).pipe(
          Effect.as(met()),
        ),
    )
    expect(outcome).toMatchObject({ _tag: "Verified" })
    expect(sh(bare, "ls-tree", "-r", "--name-only", `agent-os/${T(1)}`)).toContain("src/app/b.ts")
  })

  test("not sent back: only secrets changed, or a criterion is not met", async () => {
    const onlySecret = await attemptWithRepair(work(["src/server.key"]), answers({}))
    expect(onlySecret.prompts).toHaveLength(1)
    expect(onlySecret.outcome).toMatchObject({ _tag: "Failed" })
    const notMet = await attemptWithRepair(
      answers({ criteria: [{ met: false, evidence: "no" }] }),
      answers({}),
    )
    expect(notMet.prompts).toHaveLength(1)
    expect(notMet.outcome).toMatchObject({ _tag: "Failed" })
  })
})

describe("TaskRunnerLive: an attempt that stops before its end", () => {
  const filesOnTheBranch = () => sh(bare, "ls-tree", "-r", "--name-only", `agent-os/${T(1)}`)

  test("an attempt that uses as many tokens as its limit stops: Failed, and its work is on the branch", async () => {
    const spendsTooMuch: Behaviour = (cwd) =>
      Effect.gen(function* () {
        yield* work(["src/half.ts"])(cwd)
        const reportUsage = usageRecorders.at(-1) ?? (() => Effect.die("no session was opened"))
        yield* reportUsage({ totalTokens: 6_000_000, cachedInputTokens: 500_000 }, {})
        return yield* Effect.never
      })
    const exit = await run(spendsTooMuch, [["src/"]], (runner, store) =>
      Effect.gen(function* () {
        return yield* runner.runAttempt(P, yield* store.task(P, T(1)))
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.value).toMatchObject({ _tag: "Failed" })
    expect(JSON.stringify(exit.value.value)).toContain("limit of 5000000 tokens")
    expect(filesOnTheBranch().split("\n")).toEqual(["README.md", "src/half.ts"])
  })

  test("the agent breaks: its work is on the branch, and the next attempt knows it", async () => {
    const prompts: Array<string> = []
    const breaksThenEnds: Behaviour = (cwd, prompt) => {
      prompts.push(prompt)
      return prompts.length <= 2
        ? Effect.map(work(["src/half.ts"])(cwd), () => ({}) as RunOutcome)
        : work(["src/rest.ts"])(cwd)
    }
    const exit = await run(breaksThenEnds, [["src/"]], (runner, store) =>
      Effect.gen(function* () {
        const task = yield* store.task(P, T(1))
        const broken = yield* Effect.exit(runner.runAttempt(P, task))
        yield* store.applyChange(
          P,
          { type: "task.attempt.failed", payload: { task: T(1), note: "bad answer" } },
          me,
        )
        yield* store.claim(P, T(1), "10 minutes")
        const next = yield* runner.runAttempt(P, yield* store.task(P, T(1)))
        return { broken, next }
      }),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(String(exit.value.value.broken)).toContain("AgentProtocolError")
    expect(prompts.map(isRepair)).toEqual([false, true, false])
    expect(prompts[2]).toContain("stopped before its end")
    expect(exit.value.value.next).toMatchObject({ _tag: "Verified" })
    expect(filesOnTheBranch().split("\n")).toEqual(["README.md", "src/half.ts", "src/rest.ts"])
  })

  test("a pause: the work is on the branch; a merge that was not ended is not", async () => {
    const stopsWhileItWorks = (merge: boolean) =>
      Effect.gen(function* () {
        const working = yield* Deferred.make<void>()
        const worksForever: Behaviour = (cwd) =>
          Effect.gen(function* () {
            yield* work([merge ? "src/merged.ts" : "src/half.ts"])(cwd)
            if (merge) {
              const gitFolder = sh(cwd, "rev-parse", "--absolute-git-dir")
              yield* Effect.promise(() =>
                writeFile(join(gitFolder, "MERGE_HEAD"), `${sh(cwd, "rev-parse", "HEAD")}\n`),
              )
            }
            yield* Deferred.succeed(working, undefined)
            return yield* Effect.never
          })
        yield* Effect.promise(() =>
          run(worksForever, [["src/"]], (runner, store) =>
            Effect.gen(function* () {
              const task = yield* store.task(P, T(1))
              const attempt = yield* Effect.forkChild(runner.runAttempt(P, task))
              yield* Deferred.await(working)
              yield* Fiber.interrupt(attempt)
            }),
          ),
        )
      })
    await Effect.runPromise(stopsWhileItWorks(false))
    expect(filesOnTheBranch()).toContain("src/half.ts")
    await Effect.runPromise(stopsWhileItWorks(true))
    expect(filesOnTheBranch()).not.toContain("src/merged.ts")
  })
})

describe("TaskRunnerLive: the confirmed install command and checks", () => {
  const commands = (install: string | undefined, ...checks: Array<string>): ProjectCommands => ({
    ...(install === undefined ? {} : { install: ProjectCommand.make(install) }),
    checks: checks.map((check) => ProjectCommand.make(check)),
  })

  const attemptWithCommands = async (confirmed: ProjectCommands, behaviour: Behaviour) => {
    const prompts: Array<string> = []
    const exit = await run(
      (cwd, prompt) => {
        prompts.push(prompt)
        return behaviour(cwd, prompt)
      },
      [["src/"]],
      (runner, store) => Effect.flatMap(store.task(P, T(1)), (task) => runner.runAttempt(P, task)),
      undefined,
      confirmed,
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    return { outcome: exit.value.value, prompts, log: exit.value.log }
  }
  const filesOnTheBranch = () =>
    sh(bare, "ls-tree", "-r", "--name-only", `agent-os/${T(1)}`).split("\n")

  test("install runs before the agent and the checks after it; what they write is not in the commit", async () => {
    const installedWhenTheAgentStarts: Array<string> = []
    const { outcome, prompts } = await attemptWithCommands(
      commands(
        "echo x > made-by-install; echo x > README.md",
        "test -f src/a.ts && echo x > made-by-check",
      ),
      (cwd) => {
        installedWhenTheAgentStarts.push(sh(cwd, "status", "--porcelain"))
        return work(["src/a.ts"])(cwd)
      },
    )
    expect(outcome).toMatchObject({ _tag: "Verified" })
    expect(installedWhenTheAgentStarts).toEqual([""])
    expect(filesOnTheBranch()).toEqual(["README.md", "src/a.ts"])
    expect(sh(bare, "show", `agent-os/${T(1)}:README.md`)).toBe("app")
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain("Agent OS ran `echo x > made-by-install; echo x > README.md`")
    expect(prompts[0]).toContain("Do not run them yourself")
  })

  test("all failed checks go back to the agent once, with their output; the repaired work is verified", async () => {
    const { outcome, prompts, log } = await attemptWithCommands(
      commands(
        undefined,
        "echo no lint; test -f src/fixed.ts",
        "echo no test; test -f src/fixed.ts",
      ),
      (cwd, prompt) => work([isRepair(prompt) ? "src/fixed.ts" : "src/a.ts"])(cwd),
    )
    expect(outcome).toMatchObject({ _tag: "Verified" })
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain("<command-output>\nno lint\n</command-output>")
    expect(prompts[1]).toContain("<command-output>\nno test\n</command-output>")
    expect(filesOnTheBranch()).toContain("src/fixed.ts")
    expect(JSON.stringify(log)).toContain("ended with code 1")
  })

  test("a check that fails again after the repair fails the task, and the work is on the branch", async () => {
    const { outcome, prompts } = await attemptWithCommands(
      commands(undefined, "exit 3"),
      work(["src/a.ts"]),
    )
    expect(outcome).toEqual({
      _tag: "Failed",
      reason: "the checks failed: `exit 3` ended with code 3",
    })
    expect(prompts).toHaveLength(2)
    expect(filesOnTheBranch()).toContain("src/a.ts")
  })

  test("a failed install: the agent works, and knows why", async () => {
    const { outcome, prompts } = await attemptWithCommands(
      commands("echo no network; exit 1"),
      work(["src/a.ts"]),
    )
    expect(outcome).toMatchObject({ _tag: "Verified" })
    expect(prompts[0]).toContain("<command-output>\nno network\n</command-output>")
  })

  test("the heartbeat runs during an install: a lost claim stops it", async () => {
    const started = Date.now()
    const exit = await run(
      work(["src/a.ts"]),
      [["src/"]],
      (runner, store) =>
        Effect.gen(function* () {
          const task = yield* store.task(P, T(1))
          yield* store.applyChange(
            P,
            { type: "task.released", payload: { task: T(1), note: "x" } },
            me,
          )
          return yield* Effect.exit(runner.runAttempt(P, task))
        }),
      0.05,
      commands("sleep 20"),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(String(exit.value.value)).toContain("ClaimLost")
    expect(Date.now() - started).toBeLessThan(5000)
  })
})

describe("TaskRunnerLive helpers", () => {
  test("isConventional", () => {
    expect(isConventional("feat(api): add login")).toBe(true)
    expect(isConventional("fix!: drop v1")).toBe(true)
    expect(isConventional("Added login")).toBe(false)
    expect(isConventional("feat:no space")).toBe(false)
  })

  test("outsideFootprint: folders hold their files; append files never count", () => {
    expect(
      outsideFootprint(
        ["src/a/", "b.ts"],
        ["src/a/x.ts", "b.ts", "c.ts", "src/index.ts", "bun.lock"],
      ),
    ).toEqual(["c.ts"])
  })

  const NO_COMMANDS: CommandsOfAttempt = {
    install: { _tag: "NoInstallCommand" },
    checks: [],
    failuresAfterMerge: [],
  }
  const workspaceNames = { branch: `agent-os/${T(1)}`, baseBranch: "main", base: "abc123" }

  test("the prompt names the footprint and the PR title, and says that Agent OS commits", () => {
    const text = attemptPrompt(
      { id: T(1), spec: spec(["src/"]), reworkRounds: 0 } as never,
      workspaceNames,
      { _tag: "Nothing" },
      NO_COMMANDS,
    )
    expect(text).toContain("Write only these paths: src/.")
    expect(text).toContain("Do not commit and do not push")
    expect(text).toContain("pullRequestTitle")
    expect(text).not.toContain("went back to you")
  })

  test("the prompt of a task sent back says the round, the reason and what to fix", () => {
    const sentBack = { id: T(1), spec: spec(["src/"]), reworkRounds: 2 } as never
    const conflict = attemptPrompt(
      sentBack,
      workspaceNames,
      {
        _tag: "SentBack",
        request: { reason: "conflict", details: `${MERGE_CONFLICT_DETAILS}\n\nFailed checks: ci` },
        anAttemptStartedSinceThen: false,
        baseBranchMerge: { _tag: "WaitingForCommit", filesInConflict: ["src/a.ts"] },
      },
      NO_COMMANDS,
    )
    expect(conflict).toContain("This task went back to you (round 2 of 3).")
    expect(conflict).toContain("Resolve the conflict in these files: src/a.ts")
    expect(conflict).toContain("Also fix: Failed checks: ci")
    const checks = attemptPrompt(
      sentBack,
      workspaceNames,
      {
        _tag: "SentBack",
        request: {
          reason: "checks-failed",
          details: "ci/test",
          failedCheckLogs: [{ check: "ci/test", lastLines: "expected 1, got 2" }],
        },
        anAttemptStartedSinceThen: false,
        baseBranchMerge: { _tag: "Committed" },
      },
      NO_COMMANDS,
    )
    expect(checks).toContain("Required checks failed on your pull request: ci/test")
    expect(checks).toContain("<ci-log>\nexpected 1, got 2\n</ci-log>")
    const review = attemptPrompt(
      sentBack,
      workspaceNames,
      {
        _tag: "SentBack",
        request: { reason: "changes-requested", details: "rename x" },
        anAttemptStartedSinceThen: false,
        baseBranchMerge: { _tag: "Committed" },
      },
      NO_COMMANDS,
    )
    expect(review).toContain("A reviewer asked for changes on your pull request: rename x")
  })

  test("the prompt of a retried task says why it failed; a later rework request wins", () => {
    const failed = (note: string) =>
      ({ change: { type: "task.failed", payload: { task: T(1), note } } }) as HistoryEntry
    const rework = {
      change: {
        type: "task.rework.needed",
        payload: { task: T(1), reason: "checks-failed", details: "ci/test" },
      },
    } as HistoryEntry
    const task = (reworkRounds: number) =>
      ({ id: T(1), spec: spec(["src/"]), reworkRounds }) as unknown as Task
    const history = [rework, failed("the first"), failed("the tests fail")]
    expect(earlierWorkOf(task(0), [], 0)).toEqual({ _tag: "Nothing" })
    expect(earlierWorkOf(task(1), [...history, rework], 1)).toMatchObject({ _tag: "SentBack" })
    const prompt = attemptPrompt(
      task(0),
      workspaceNames,
      earlierWorkOf(task(0), history, 1),
      NO_COMMANDS,
    )
    expect(prompt).toContain("An earlier attempt of this task failed: the tests fail")
    expect(prompt).not.toContain("ci/test")
  })

  test("the prompt of a task whose attempt stopped says to go on from the unfinished work", () => {
    const task = { id: T(1), spec: spec(["src/"]), reworkRounds: 0 } as unknown as Task
    const prompt = attemptPrompt(task, workspaceNames, earlierWorkOf(task, [], 1), NO_COMMANDS)
    expect(prompt).toContain("stopped before its end")
    expect(prompt).toContain("git diff abc123 HEAD")
    expect(prompt).toContain(
      "when it has the work already, from you or an earlier attempt, answer changed",
    )
  })

  test("lastReworkRequest: the last task.rework.needed of the history, or none", () => {
    const entry = (change: HistoryEntry["change"]) => ({ change }) as HistoryEntry
    const verified = entry({
      type: "task.verified",
      payload: { task: T(1), pullRequest: { title: "feat: x", body: "" } },
    })
    const rework = (details: string) =>
      entry({
        type: "task.rework.needed",
        payload: { task: T(1), reason: "checks-failed", details },
      })
    expect(lastReworkRequest([verified])).toBeUndefined()
    expect(lastReworkRequest([rework("one"), verified, rework("two")])).toEqual({
      reason: "checks-failed",
      details: "two",
    })
  })
})
