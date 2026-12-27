import { describe, expect, test } from "bun:test"
import {
  type Actor,
  type AutonomyLevel,
  DEFAULT_SETTINGS,
  type DeviceId,
  type DiscussionId,
  type MergeMode,
  type ProjectId,
  type RepoPath,
  type RequirementId,
  type RequirementText,
  type RequirementVersion,
  type TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { FakeForge, forgeApiFake } from "../../forge/index.ts"
import { Permissions } from "../../permission/index.ts"
import { type ProjectRecord, ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { PullRequestSync } from "../PullRequestSync.ts"
import { TaskWorktrees } from "../TaskWorktrees.ts"
import { PullRequestSyncLive } from "./PullRequestSyncLive.ts"
import { lastReworkRequest } from "./TaskRunnerLive.ts"

const P = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const R = "req_01ARZ3NDEKTSV4RRFFQ69G5FAV" as RequirementId
const T = (n: number) => `tsk_01ARZ3NDEKTSV4RRFFQ69G5FA${n}` as TaskId
const DEVICE = "dmn_01ARZ3NDEKTSV4RRFFQ69G5FAV" as DeviceId
const me: Actor = { kind: "daemon", id: DEVICE }
const PULL_REQUEST = { title: "feat: add the thing", body: "did it" }
const branchOf = (n: number) => `agent-os/${T(n)}`

const projectRecord = (pushed: boolean): ProjectRecord => ({
  id: P,
  repo: "/repo",
  name: "app",
  createdAt: DateTime.makeUnsafe("2026-12-21T00:00:00Z"),
  forge: {
    provider: "gitea",
    url: "http://forge.test",
    owner: "agent-os",
    name: "app",
    branch: "main",
    ...(pushed ? { pushedAt: DateTime.makeUnsafe("2026-12-21T00:00:00Z") } : {}),
  },
})

const spec = (n: number) => ({
  title: `task ${n}`,
  instructions: "",
  acceptanceCriteria: [],
  provides: [],
  needs: [],
  uses: [],
  alters: [],
  writes: [`src/t${n}.ts` as RepoPath],
})

interface Setup {
  readonly syncPullRequests: Effect.Effect<
    Effect.Success<ReturnType<PullRequestSync["Service"]["syncPullRequestsOfProject"]>>,
    unknown
  >
  /** What each attempt of task `n` does before its agent starts. */
  readonly reopenPullRequest: (n: number) => Effect.Effect<void, unknown>
  readonly store: ProjectStateStore["Service"]
  readonly forge: FakeForge
  /** Claims task `n`, then applies `task.verified` with the PR text; its branch is on the forge. */
  readonly verify: (n: number) => Effect.Effect<void, unknown>
  readonly statusOf: (n: number) => Effect.Effect<string, unknown>
  /** The tasks whose local branch the PullRequestSync deleted, in order. */
  readonly deletedTaskBranches: ReadonlyArray<TaskId>
}

const run = <A>(
  body: (setup: Setup) => Effect.Effect<A, unknown>,
  options: {
    readonly mergeMode?: MergeMode
    readonly pushed?: boolean
    readonly autonomy?: AutonomyLevel
  } = {},
) => {
  const forge = new FakeForge()
  const deletedTaskBranches: Array<TaskId> = []
  const store = ProjectStateStoreSqlite.pipe(
    Layer.provide(
      Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "t", createdAt: new Date(0) }),
    ),
    Layer.provideMerge(makeStateDatabaseForTests()),
  )
  const layer = PullRequestSyncLive.pipe(
    Layer.provide([
      forgeApiFake(forge),
      Layer.succeed(Permissions, {
        answererForAttempt: () => Effect.die("unused"),
        overview: () => Effect.die("unused"),
        answer: () => Effect.die("unused"),
        revoke: () => Effect.die("unused"),
        autonomyOf: () => Effect.succeed(options.autonomy ?? "Balanced"),
        setAutonomy: () => Effect.die("unused"),
      }),
      Layer.succeed(Settings, {
        get: Effect.succeed({ ...DEFAULT_SETTINGS, "review.merge": options.mergeMode ?? "auto" }),
        set: () => Effect.die("unused"),
      }),
      Layer.succeed(ProjectRegistry, {
        save: () => Effect.die("unused"),
        forget: () => Effect.die("unused"),
        setAppearance: () => Effect.die("unused"),
        list: Effect.succeed([
          { _tag: "Ok" as const, record: projectRecord(options.pushed ?? true) },
        ]),
      }),
      Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "t", createdAt: new Date(0) }),
      Layer.succeed(TaskWorktrees, {
        prepareWorktree: () => Effect.die("unused"),
        removeWorktree: () => Effect.die("unused"),
        removeLeftoverWorktrees: () => Effect.die("unused"),
        deleteTaskBranch: (_project, task) =>
          Effect.sync(() => void deletedTaskBranches.push(task)),
      }),
    ]),
    Layer.provideMerge(store),
    Layer.provide(BunServices.layer),
  )
  return Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* ProjectStateStore
      const apply = (change: Parameters<typeof s.applyChange>[1]) => s.applyChange(P, change, me)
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
      for (const n of [1, 2]) {
        yield* apply({
          type: "task.planned",
          payload: { task: T(n), requirement: R, version: 1 as RequirementVersion, spec: spec(n) },
        })
      }
      yield* apply({ type: "task.edge.added", payload: { from: T(2), to: T(1) } })
      const pullRequestSync = yield* PullRequestSync
      return yield* body({
        syncPullRequests: pullRequestSync.syncPullRequestsOfProject(P),
        reopenPullRequest: (n) =>
          Effect.flatMap(s.task(P, T(n)), (task) =>
            pullRequestSync.reopenPullRequestOfRetriedTask(P, task),
          ),
        store: s,
        forge,
        deletedTaskBranches,
        verify: (n) =>
          Effect.gen(function* () {
            forge.pushBranch(branchOf(n), `head-${n}`)
            yield* s.claim(P, T(n), "10 minutes")
            yield* apply({
              type: "task.verified",
              payload: { task: T(n), pullRequest: PULL_REQUEST },
            })
          }),
        statusOf: (n) => Effect.map(s.task(P, T(n)), (task) => task.status),
      })
    }).pipe(Effect.provide(layer)),
  )
}

const counts = (report: object) =>
  Object.fromEntries(Object.entries(report).filter(([, count]) => count > 0))

describe("PullRequestSyncLive", () => {
  test("auto: opens the PR of a verified task, then merges it; the dependent task is ready", async () => {
    const result = await run(
      ({ syncPullRequests, store, forge, verify, statusOf, deletedTaskBranches }) =>
        Effect.gen(function* () {
          yield* verify(1)
          const firstRound = yield* syncPullRequests
          const linked = yield* store.task(P, T(1))
          const secondRound = yield* syncPullRequests
          const ready = (yield* store.readyTasks(P)).map((task) => task.id)
          return {
            firstRound: counts(firstRound),
            linked,
            secondRound: counts(secondRound),
            status: yield* statusOf(1),
            ready,
            opened: forge.pullRequestNumbered(1).text,
            calls: forge.calls,
            deletedTaskBranches,
          }
        }),
    )
    expect(result.firstRound).toEqual({ linkedPullRequests: 1 })
    expect(result.linked).toMatchObject({
      status: "in_review",
      pr: { number: 1, url: "http://forge.test/agent-os/repo/pulls/1" },
    })
    expect(result.opened).toEqual(PULL_REQUEST)
    expect(result.secondRound).toEqual({ mergedPullRequests: 1, completedTasks: 1 })
    expect(result.status).toBe("done")
    expect(result.ready).toEqual([T(2)])
    expect(result.calls).toContain("squashMergePullRequest 1 feat: add the thing")
    expect(result.deletedTaskBranches).toEqual([T(1)])
  })

  test("a PR on the branch from before a crash is linked, not opened again", async () => {
    const found = await run(({ syncPullRequests, store, forge }) =>
      Effect.gen(function* () {
        forge.pushBranch(branchOf(1), "head-1")
        forge.pullRequests.set(7, {
          number: 7,
          url: "http://forge.test/pulls/7",
          base: "main",
          branch: branchOf(1),
          text: PULL_REQUEST,
          state: "open",
          pullRequestHead: "head-1",
          mergesWithoutConflict: true,
          behindBaseBranch: false,
          requiredChecks: [],
          latestReviews: [],
        })
        yield* store.claim(P, T(1), "10 minutes")
        yield* store.applyChange(
          P,
          { type: "task.verified", payload: { task: T(1), pullRequest: PULL_REQUEST } },
          me,
        )
        yield* syncPullRequests
        return {
          pr: (yield* store.task(P, T(1))).pr,
          opened: forge.calls.some((call) => call.startsWith("openPullRequest")),
        }
      }),
    )
    expect(found).toEqual({ pr: { number: 7, url: "http://forge.test/pulls/7" }, opened: false })
  })

  test("manual: waits for a person; a merge by a person completes the task", async () => {
    const result = await run(
      ({ syncPullRequests, forge, verify, statusOf, deletedTaskBranches }) =>
        Effect.gen(function* () {
          yield* verify(1)
          yield* syncPullRequests
          const waited = counts(yield* syncPullRequests)
          forge.mergeAsPerson(1)
          const afterMerge = counts(yield* syncPullRequests)
          return { waited, afterMerge, status: yield* statusOf(1), deletedTaskBranches }
        }),
      { mergeMode: "manual" },
    )
    expect(result).toEqual({
      waited: {},
      afterMerge: { completedTasks: 1 },
      status: "done",
      deletedTaskBranches: [T(1)],
    })
  })

  test("Careful: the user merges, also when the device setting is auto", async () => {
    const result = await run(
      ({ syncPullRequests, forge, verify, statusOf }) =>
        Effect.gen(function* () {
          yield* verify(1)
          yield* syncPullRequests
          const waited = counts(yield* syncPullRequests)
          forge.mergeAsPerson(1)
          const afterMerge = counts(yield* syncPullRequests)
          return { waited, afterMerge, status: yield* statusOf(1) }
        }),
      { mergeMode: "auto", autonomy: "Careful" },
    )
    expect(result).toEqual({ waited: {}, afterMerge: { completedTasks: 1 }, status: "done" })
  })

  test("a PR closed with no merge fails the task, and so the requirement", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify, statusOf }) =>
      Effect.gen(function* () {
        yield* verify(1)
        yield* syncPullRequests
        forge.closeAsPerson(1)
        const report = counts(yield* syncPullRequests)
        const task = yield* store.task(P, T(1))
        return { report, status: yield* statusOf(1), note: task.note }
      }),
    )
    expect(result).toEqual({
      report: { failedTasks: 1 },
      status: "failed",
      note: "PR closed with no merge",
    })
  })

  test("the attempt of a retried task opens the PR that a person closed; the same PR then merges", async () => {
    const result = await run(
      ({ syncPullRequests, reopenPullRequest, store, forge, verify, statusOf }) =>
        Effect.gen(function* () {
          yield* verify(1)
          yield* syncPullRequests
          forge.closeAsPerson(1)
          yield* syncPullRequests
          yield* store.applyChange(P, { type: "task.retried", payload: { task: T(1) } }, me)
          yield* store.claim(P, T(1), "10 minutes")
          yield* store.applyChange(P, { type: "task.released", payload: { task: T(1) } }, me)
          yield* reopenPullRequest(1)
          const stateBeforeAgentStarts = forge.pullRequestNumbered(1).state
          yield* verify(1)
          const linked = counts(yield* syncPullRequests)
          const merged = counts(yield* syncPullRequests)
          return {
            stateBeforeAgentStarts,
            linked,
            merged,
            status: yield* statusOf(1),
            pullRequestCount: forge.pullRequests.size,
          }
        }),
    )
    expect(result).toEqual({
      stateBeforeAgentStarts: "open",
      linked: { linkedPullRequests: 1 },
      merged: { mergedPullRequests: 1, completedTasks: 1 },
      status: "done",
      pullRequestCount: 1,
    })
  })

  test("a task that the user did not retry asks the forge nothing before its attempt", async () => {
    const calls = await run(({ syncPullRequests, reopenPullRequest, verify, forge }) =>
      Effect.gen(function* () {
        yield* verify(1)
        yield* syncPullRequests
        const callCount = forge.calls.length
        yield* reopenPullRequest(1)
        return forge.calls.slice(callCount)
      }),
    )
    expect(calls).toEqual([])
  })

  test("a failed check sends the task back; after MAX_REWORK_ROUNDS it fails", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify, statusOf }) =>
      Effect.gen(function* () {
        const reports: Array<object> = []
        for (let round = 1; round <= 4; round++) {
          yield* verify(1)
          yield* syncPullRequests
          forge.setRequiredChecks(1, [{ name: "test", state: "failure" }])
          reports.push(counts(yield* syncPullRequests))
        }
        const task = yield* store.task(P, T(1))
        return { reports, status: yield* statusOf(1), note: task.note }
      }),
    )
    expect(result.reports).toEqual([
      { tasksSentBackToAgent: 1 },
      { tasksSentBackToAgent: 1 },
      { tasksSentBackToAgent: 1 },
      { failedTasks: 1 },
    ])
    expect(result.status).toBe("failed")
    expect(result.note).toContain("sent back to the agent 3 times; still checks-failed")
  })

  test("the CI log of a failed check goes with the task; without the log it goes back too", async () => {
    const { withLog, withoutLog } = await run(({ syncPullRequests, store, forge, verify }) =>
      Effect.gen(function* () {
        const sendBackForFailedCheck = Effect.gen(function* () {
          yield* verify(1)
          yield* syncPullRequests
          forge.setRequiredChecks(1, [
            { name: "test", state: "failure" },
            { name: "lint", state: "success" },
          ])
          yield* syncPullRequests
          return lastReworkRequest(yield* store.history(P, T(1)))
        })
        forge.logsOfFailedChecks.set("test", "expected 1, got 2").set("lint", "ok")
        const withLog = yield* sendBackForFailedCheck
        forge.failNextCall("readLogsOfFailedChecks")
        return { withLog, withoutLog: yield* sendBackForFailedCheck }
      }),
    )
    const request = { reason: "checks-failed", details: "Failed checks: test" } as const
    expect(withLog).toEqual({
      ...request,
      failedCheckLogs: [{ check: "test", lastLines: "expected 1, got 2" }],
    })
    expect(withoutLog).toEqual(request)
  })

  test("a PR behind its base is rebased on the forge; a pending check and a discussion wait", async () => {
    const result = await run(
      ({ syncPullRequests, store, forge, verify }) =>
        Effect.gen(function* () {
          yield* verify(1)
          yield* syncPullRequests
          forge.changePullRequest(1, { behindBaseBranch: true })
          const behind = counts(yield* syncPullRequests)
          forge.setRequiredChecks(1, [{ name: "test", state: "pending" }])
          const pending = counts(yield* syncPullRequests)
          forge.setRequiredChecks(1, [{ name: "test", state: "success" }])
          yield* store.applyChange(
            P,
            {
              type: "discussion.opened",
              payload: {
                discussion: "dsc_01ARZ3NDEKTSV4RRFFQ69G5FAV" as DiscussionId,
                requirement: R,
                question: "Which one?",
                blocks: [T(1)],
              },
            },
            me,
          )
          const discussion = counts(yield* syncPullRequests)
          return { behind, pending, discussion }
        }),
      { mergeMode: "auto" },
    )
    expect(result).toEqual({
      behind: { updatedPullRequestBranches: 1 },
      pending: {},
      discussion: {},
    })
  })

  test("a project not pushed yet: nothing to do, no forge call", async () => {
    const result = await run(
      ({ syncPullRequests, forge }) =>
        Effect.gen(function* () {
          return { report: counts(yield* syncPullRequests), calls: forge.calls }
        }),
      { pushed: false },
    )
    expect(result).toEqual({ report: {}, calls: [] })
  })

  test("a forge error stops the round with the error", async () => {
    const result = await run(({ syncPullRequests, forge, verify, statusOf }) =>
      Effect.gen(function* () {
        yield* verify(1)
        forge.failNextCall("findPullRequestByBranch")
        const error = yield* Effect.flip(syncPullRequests)
        return { error, status: yield* statusOf(1) }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "ForgeApiError", retryable: true })
    expect(result.status).toBe("verified")
  })

  test("a discarded task: its open PR closes with a comment once; its local branch goes", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify, deletedTaskBranches }) =>
      Effect.gen(function* () {
        yield* verify(1)
        yield* syncPullRequests
        yield* store.applyChange(P, { type: "task.discarded", payload: { task: T(1) } }, me)
        yield* store.applyChange(P, { type: "task.discarded", payload: { task: T(2) } }, me)
        yield* store.applyChange(
          P,
          { type: "requirement.cancelled", payload: { requirement: R } },
          me,
        )
        const first = counts(yield* syncPullRequests)
        const again = counts(yield* syncPullRequests)
        const task = yield* store.task(P, T(1))
        return {
          first,
          again,
          closeCall: forge.calls.find((call) => call.startsWith("closePullRequest")),
          state: forge.pullRequestNumbered(1).state,
          closed: task.pr?.closedAt !== undefined,
          deletedTaskBranches: [...deletedTaskBranches],
        }
      }),
    )
    expect(result).toEqual({
      first: { closedPullRequests: 1 },
      again: {},
      closeCall: `closePullRequest 1 Agent OS discarded this task: requirement ${R} was cancelled.`,
      state: "closed",
      closed: true,
      deletedTaskBranches: [T(1)],
    })
  })

  test("a discarded task whose PR a person merged meanwhile: only pr.closed, no close call", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify }) =>
      Effect.gen(function* () {
        yield* verify(1)
        yield* syncPullRequests
        yield* store.applyChange(P, { type: "task.discarded", payload: { task: T(1) } }, me)
        forge.mergeAsPerson(1)
        const report = counts(yield* syncPullRequests)
        return {
          report,
          closeCalls: forge.calls.filter((call) => call.startsWith("closePullRequest")).length,
          status: (yield* store.task(P, T(1))).status,
        }
      }),
    )
    expect(result).toEqual({
      report: { closedPullRequests: 1 },
      closeCalls: 0,
      status: "discarded",
    })
  })
})

describe("PullRequestSyncLive: a requirement cancelled during a round", () => {
  const cancelRequirement = (store: ProjectStateStore["Service"]) =>
    Effect.gen(function* () {
      for (const n of [1, 2]) {
        yield* store.applyChange(P, { type: "task.discarded", payload: { task: T(n) } }, me)
      }
      yield* store.applyChange(
        P,
        { type: "requirement.cancelled", payload: { requirement: R } },
        me,
      )
    }).pipe(Effect.orDie)

  test("while the PR of a verified task opens: the PR closes with a comment, with no link", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify }) =>
      Effect.gen(function* () {
        yield* verify(1)
        forge.beforeNextCall("openPullRequest", cancelRequirement(store))
        const report = counts(yield* syncPullRequests)
        const again = counts(yield* syncPullRequests)
        return {
          report,
          again,
          state: forge.pullRequestNumbered(1).state,
          closeCalls: forge.calls.filter((call) => call.startsWith("closePullRequest")).length,
          task: yield* store.task(P, T(1)),
        }
      }),
    )
    expect(result).toMatchObject({
      report: { closedPullRequests: 1 },
      again: {},
      state: "closed",
      closeCalls: 1,
      task: { status: "discarded" },
    })
    expect(result.task.pr).toBeUndefined()
  })

  test("while the facts of a mergeable PR are read: no merge; the next round closes the PR", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify }) =>
      Effect.gen(function* () {
        yield* verify(1)
        yield* syncPullRequests
        forge.beforeNextCall("readPullRequestFacts", cancelRequirement(store))
        const report = counts(yield* syncPullRequests)
        const stateAfterRound = forge.pullRequestNumbered(1).state
        const nextReport = counts(yield* syncPullRequests)
        return {
          report,
          stateAfterRound,
          nextReport,
          state: forge.pullRequestNumbered(1).state,
          merges: forge.calls.filter((call) => call.startsWith("squashMerge")).length,
        }
      }),
    )
    expect(result).toEqual({
      report: {},
      stateAfterRound: "open",
      nextReport: { closedPullRequests: 1 },
      state: "closed",
      merges: 0,
    })
  })

  test("while the CI log of a failed check is read: the task stays discarded", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify, statusOf }) =>
      Effect.gen(function* () {
        yield* verify(1)
        yield* syncPullRequests
        forge.setRequiredChecks(1, [{ name: "test", state: "failure" }])
        forge.beforeNextCall("readLogsOfFailedChecks", cancelRequirement(store))
        return { report: counts(yield* syncPullRequests), status: yield* statusOf(1) }
      }),
    )
    expect(result).toEqual({ report: {}, status: "discarded" })
  })

  test("while a PR merges: the task stays discarded; the next round only applies pr.closed", async () => {
    const result = await run(({ syncPullRequests, store, forge, verify }) =>
      Effect.gen(function* () {
        yield* verify(1)
        yield* syncPullRequests
        forge.beforeNextCall("squashMergePullRequest", cancelRequirement(store))
        const report = counts(yield* syncPullRequests)
        const nextReport = counts(yield* syncPullRequests)
        const task = yield* store.task(P, T(1))
        return {
          report,
          nextReport,
          status: task.status,
          closed: task.pr?.closedAt !== undefined,
          closeCalls: forge.calls.filter((call) => call.startsWith("closePullRequest")).length,
        }
      }),
    )
    expect(result).toEqual({
      report: { mergedPullRequests: 1 },
      nextReport: { closedPullRequests: 1 },
      status: "discarded",
      closed: true,
      closeCalls: 0,
    })
  })
})
