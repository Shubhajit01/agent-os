import { describe, expect, test } from "bun:test"
import {
  type Actor,
  DEFAULT_SETTINGS,
  type DeviceId,
  type ProjectId,
  type RepoPath,
  type RequirementId,
  type RequirementText,
  type RequirementVersion,
  type SchedulerStatus,
  type TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Deferred, type Duration, Effect, Exit, Layer, Stream } from "effect"
import { AgentAuthRequired, AgentProtocolError, AgentUsageLimitReached } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ForgeApiError, ForgeNotConnected } from "../../forge/index.ts"
import { GitError } from "../../git/index.ts"
import { type ListedProject, ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import {
  DaemonEvents,
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { PullRequestSync } from "../PullRequestSync.ts"
import { Scheduler } from "../Scheduler.ts"
import { type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"
import { TaskWorktrees } from "../TaskWorktrees.ts"

type AttemptError = Effect.Error<ReturnType<TaskRunner["Service"]["runAttempt"]>>

import { finalChange, makeSchedulerLive, reasonOf } from "./SchedulerLive.ts"

const PULL_REQUEST = { title: "feat: do it", body: "did it" }

const P = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const R = "req_01ARZ3NDEKTSV4RRFFQ69G5FAV" as RequirementId
const T = (n: number) => `tsk_01ARZ3NDEKTSV4RRFFQ69G5FA${n}` as TaskId
const DEVICE = "dmn_01ARZ3NDEKTSV4RRFFQ69G5FAV" as DeviceId
const me: Actor = { kind: "daemon", id: DEVICE }

type Result = Exit.Exit<AttemptOutcome, AttemptError>

/** The fake runner: each attempt waits until the test settles it with `finish`. */
const makeRunner = Effect.gen(function* () {
  const waiting = new Map<TaskId, Deferred.Deferred<AttemptOutcome, AttemptError>>()
  const started: Array<TaskId> = []
  const deferred = (task: TaskId) =>
    Effect.gen(function* () {
      const known = waiting.get(task)
      if (known !== undefined) return known
      const d = yield* Deferred.make<AttemptOutcome, AttemptError>()
      waiting.set(task, d)
      return d
    })
  return {
    started,
    finish: (task: TaskId, result: Result) =>
      Effect.flatMap(deferred(task), (d) => Effect.asVoid(Deferred.done(d, result))),
    layer: Layer.succeed(TaskRunner, {
      runAttempt: (_project, task) =>
        Effect.gen(function* () {
          started.push(task.id)
          const d = yield* deferred(task.id)
          return yield* Deferred.await(d).pipe(
            Effect.ensuring(Effect.sync(() => waiting.delete(task.id))),
          )
        }),
    }),
  }
})

/** Under load a step can take long, so no test guesses its time. */
const waitUntil = <E>(what: string, isTrue: Effect.Effect<boolean, E>) =>
  Effect.gen(function* () {
    for (let looks = 0; looks < 800; looks++) {
      if (yield* isTrue) return
      yield* Effect.sleep("5 millis")
    }
    return yield* Effect.die(`not true after 4 seconds: ${what}`)
  })

const waitForStarts = (started: ReadonlyArray<TaskId>, count: number) =>
  waitUntil(
    `${count} attempts started`,
    Effect.sync(() => started.length >= count),
  )

const spec = (writes: string) => ({
  title: "t",
  instructions: "",
  acceptanceCriteria: [],
  provides: [],
  needs: [],
  uses: [],
  alters: [],
  writes: [writes as RepoPath],
})

const run = <A, E>(
  body: (s: {
    readonly scheduler: Scheduler["Service"]
    readonly store: ProjectStateStore["Service"]
    readonly daemonEvents: DaemonEvents["Service"]
    readonly finish: (task: TaskId, result: Result) => Effect.Effect<void>
    readonly started: ReadonlyArray<TaskId>
    readonly removedLeftoverWorktrees: ReadonlyArray<TaskId>
  }) => Effect.Effect<A, E>,
  options: {
    readonly tasks?: number
    readonly parallel?: number
    readonly claimsOnItsOwn?: boolean
    readonly shortestUsageLimitWait?: Duration.Input
    /** The fake PR check of each round; with none, rounds check no PR. */
    readonly syncPullRequests?: PullRequestSync["Service"]["syncPullRequestsOfProject"]
    readonly reopenPullRequest?: PullRequestSync["Service"]["reopenPullRequestOfRetriedTask"]
    /** Runs on the planned tasks before the scheduler starts, as a daemon that stopped did. */
    readonly beforeDaemonStart?: (
      store: ProjectStateStore["Service"],
    ) => Effect.Effect<void, unknown>
  } = {},
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const runner = yield* makeRunner
      const removedLeftoverWorktrees: Array<TaskId> = []
      const store = ProjectStateStoreSqlite.pipe(
        Layer.provide(
          Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "t", createdAt: new Date(0) }),
        ),
        Layer.provideMerge(makeStateDatabaseForTests()),
      )
      const schedulerLayer = makeSchedulerLive({
        claimsOnItsOwn: options.claimsOnItsOwn ?? false,
        checksPullRequestsOnItsOwn: options.syncPullRequests !== undefined,
        ...(options.shortestUsageLimitWait === undefined
          ? {}
          : { shortestUsageLimitWait: options.shortestUsageLimitWait }),
      }).pipe(
        Layer.provide([
          runner.layer,
          Layer.succeed(PullRequestSync, {
            syncPullRequestsOfProject: options.syncPullRequests ?? (() => Effect.die("unused")),
            reopenPullRequestOfRetriedTask: options.reopenPullRequest ?? (() => Effect.void),
          }),
          Layer.succeed(TaskWorktrees, {
            prepareWorktree: () => Effect.die("unused"),
            removeWorktree: () => Effect.die("unused"),
            removeLeftoverWorktrees: (_project, tasks) =>
              Effect.sync(() => void removedLeftoverWorktrees.push(...tasks)),
            deleteTaskBranch: () => Effect.die("unused"),
          }),
          Layer.succeed(Settings, {
            get: Effect.succeed({
              ...DEFAULT_SETTINGS,
              "execution.parallel": options.parallel ?? 2,
              "review.pollSeconds": 3600,
            }),
            set: () => Effect.die("unused"),
          }),
          Layer.succeed(ProjectRegistry, {
            save: () => Effect.die("unused"),
            forget: () => Effect.die("unused"),
            setAppearance: () => Effect.die("unused"),
            list: Effect.succeed(
              options.beforeDaemonStart === undefined
                ? []
                : [{ record: { id: P } } as ListedProject],
            ),
          }),
          Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "t", createdAt: new Date(0) }),
        ]),
        Layer.provide(BunServices.layer),
      )
      return yield* Effect.gen(function* () {
        const s = yield* ProjectStateStore
        const apply = (c: Parameters<typeof s.applyChange>[1]) => s.applyChange(P, c, me)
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
        for (let i = 1; i <= (options.tasks ?? 3); i++) {
          yield* apply({
            type: "task.planned",
            payload: {
              task: T(i),
              requirement: R,
              version: 1 as RequirementVersion,
              spec: spec(`src/t${i}.ts`),
            },
          })
        }
        if (options.beforeDaemonStart !== undefined) yield* options.beforeDaemonStart(s)
        return yield* Effect.gen(function* () {
          const scheduler = yield* Scheduler
          return yield* body({
            scheduler,
            store: s,
            daemonEvents: yield* DaemonEvents,
            // Settles the attempt, then waits until the scheduler has applied its end.
            finish: (task, result) =>
              Effect.andThen(
                runner.finish(task, result),
                waitUntil(
                  `the attempt of ${task} ended`,
                  Effect.map(
                    scheduler.status(P),
                    ({ inFlight }) => !inFlight.some((a) => a.task === task),
                  ),
                ),
              ),
            started: runner.started,
            removedLeftoverWorktrees,
          })
        }).pipe(Effect.provide(schedulerLayer))
      }).pipe(Effect.provide(store))
    }),
  )

/**
 * Starts a watcher of `daemonEvents` that keeps each `SchedulerStatusChanged`, and returns once it
 * listens (a few yields let its fiber subscribe).
 */
const watchSchedulerStatuses = (daemonEvents: DaemonEvents["Service"]) =>
  Effect.gen(function* () {
    const seen: Array<SchedulerStatus> = []
    yield* Stream.runForEach(daemonEvents.subscribe, (event) =>
      Effect.sync(() => {
        if (event._tag === "SchedulerStatusChanged") seen.push(event.status)
      }),
    ).pipe(Effect.forkChild)
    for (let i = 0; i < 10; i++) yield* Effect.yieldNow
    return seen
  })

const statusOf = (store: ProjectStateStore["Service"], n: number) =>
  Effect.map(store.task(P, T(n)), (t) => ({ status: t.status, note: t.note, attempts: t.attempts }))

describe("SchedulerLive", () => {
  test("daemon start after a crash: claims of the stopped daemon go; work trees of ended tasks go", async () => {
    const result = await run(
      ({ store, removedLeftoverWorktrees }) =>
        Effect.gen(function* () {
          const tasks = yield* store.tasks(P)
          return { tasks, removedLeftoverWorktrees }
        }),
      {
        beforeDaemonStart: (store) =>
          Effect.gen(function* () {
            const apply = (c: Parameters<typeof store.applyChange>[1]) =>
              store.applyChange(P, c, me)
            yield* store.claim(P, T(1), "5 minutes")
            yield* store.claim(P, T(2), "5 minutes")
            yield* apply({ type: "task.started", payload: { task: T(2), attempt: 1 } })
            yield* store.claim(P, T(3), "5 minutes")
            yield* apply({ type: "task.started", payload: { task: T(3), attempt: 1 } })
            yield* apply({ type: "task.failed", payload: { task: T(3), note: "x" } })
          }),
      },
    )
    expect(result.tasks.map((t) => t.status)).toEqual(["planned", "planned", "failed"])
    expect(result.removedLeftoverWorktrees).toEqual([T(3)])
  })

  test("claiming takes ready tasks up to execution.parallel; status shows them", async () => {
    const result = await run(({ scheduler }) =>
      Effect.gen(function* () {
        const first = yield* scheduler.claimAndStartReadyTasks(P)
        const second = yield* scheduler.claimAndStartReadyTasks(P)
        return { first, second, status: yield* scheduler.status(P) }
      }),
    )
    expect(result.first).toBe(2)
    expect(result.second).toBe(0)
    expect(result.status.inFlight.map((a) => a.task)).toEqual([T(1), T(2)])
    expect(result.status).toMatchObject({ paused: false, parallel: 2 })
  })

  test("outcomes: verified, done (no change), failed, failed (conflict)", async () => {
    const result = await run(
      ({ scheduler, store, finish }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          yield* finish(
            T(1),
            Exit.succeed({ _tag: "Verified", branch: "b", head: "h", pullRequest: PULL_REQUEST }),
          )
          yield* finish(T(2), Exit.succeed({ _tag: "NoChange", reason: "already there" }))
          yield* finish(T(3), Exit.succeed({ _tag: "Failed", reason: "tests fail" }))
          return [yield* statusOf(store, 1), yield* statusOf(store, 2), yield* statusOf(store, 3)]
        }),
      { parallel: 3 },
    )
    expect(result).toEqual([
      { status: "verified", note: undefined, attempts: 1 },
      { status: "done", note: "already there", attempts: 1 },
      { status: "failed", note: "tests fail", attempts: 1 },
    ])
    expect(finalChange(T(1), { _tag: "Conflict", paths: ["src/a.ts" as RepoPath] })).toMatchObject({
      type: "task.failed",
      payload: { note: expect.stringContaining("src/a.ts") },
    })
  })

  test("no agent starts while the PR of a retried task cannot open again; the project pauses", async () => {
    const result = await run(
      ({ scheduler, store, started }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          const released = yield* statusOf(store, 1).pipe(
            Effect.repeat({ until: (task) => task.status === "planned" }),
          )
          return { released, started, paused: (yield* scheduler.status(P)).paused }
        }),
      {
        tasks: 1,
        reopenPullRequest: () =>
          Effect.fail(
            new ForgeApiError({
              operation: "reopenPullRequest",
              reason: "the forge is down",
              retryable: true,
            }),
          ),
      },
    )
    expect(result).toEqual({
      released: { status: "planned", note: "ForgeApiError: the forge is down", attempts: 1 },
      started: [],
      paused: true,
    })
  })

  test("an error releases the task; the third attempt fails it", async () => {
    const result = await run(
      ({ scheduler, store, finish }) =>
        Effect.gen(function* () {
          const err = Exit.fail(new AgentProtocolError({ reason: "broken pipe" }))
          const seen = []
          for (let i = 0; i < 3; i++) {
            yield* scheduler.claimAndStartReadyTasks(P)
            yield* finish(T(1), err)
            seen.push(yield* statusOf(store, 1))
          }
          return seen
        }),
      { tasks: 1 },
    )
    expect(result.map((s) => [s.status, s.attempts])).toEqual([
      ["planned", 1],
      ["planned", 2],
      ["failed", 3],
    ])
    expect(result[0]?.note).toContain("AgentProtocolError")
  })

  test("AgentAuthRequired releases the task and pauses the project until resume", async () => {
    const result = await run(
      ({ scheduler, store, finish }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          yield* finish(T(1), Exit.fail(new AgentAuthRequired({ command: "claude", methods: [] })))
          const paused = yield* scheduler.status(P)
          const none = yield* scheduler.claimAndStartReadyTasks(P)
          const task = yield* statusOf(store, 1)
          yield* scheduler.resume(P)
          const again = yield* scheduler.claimAndStartReadyTasks(P)
          return { paused, none, task, again, after: yield* statusOf(store, 1) }
        }),
      { tasks: 1 },
    )
    expect(result.paused).toMatchObject({
      paused: true,
      reason: expect.objectContaining({ errorCode: "AgentAuthRequired" }),
    })
    expect(result.none).toBe(0)
    expect(result.task.status).toBe("planned")
    expect(result.again).toBe(1)
    expect(result.after).toMatchObject({ status: "claimed", attempts: 2 })
  })

  test("pause stops attempts in flight and releases their tasks", async () => {
    const result = await run(({ scheduler, store }) =>
      Effect.gen(function* () {
        yield* scheduler.claimAndStartReadyTasks(P)
        const status = yield* scheduler.pause(P)
        yield* waitUntil(
          "the task is released",
          Effect.map(statusOf(store, 1), (task) => task.status === "planned"),
        )
        return {
          status,
          t1: yield* statusOf(store, 1),
          after: yield* scheduler.status(P),
        }
      }),
    )
    expect(result.status).toMatchObject({ paused: true, reason: { _tag: "PausedByUser" } })
    expect(result.t1).toMatchObject({ status: "planned", note: "stopped" })
    expect(result.after.inFlight).toEqual([])
  })

  test("a watching GUI gets each status: attempts starting, pause, resume", async () => {
    const statuses = await run(({ scheduler, daemonEvents }) =>
      Effect.gen(function* () {
        const seen = yield* watchSchedulerStatuses(daemonEvents)
        yield* scheduler.claimAndStartReadyTasks(P)
        yield* scheduler.pause(P)
        yield* scheduler.resume(P)
        yield* waitUntil(
          "the GUI saw the pause, then the resume",
          Effect.sync(() => seen.some(({ paused }) => paused) && seen.at(-1)?.paused === false),
        )
        return seen
      }),
    )
    expect(statuses.some((status) => status.inFlight.length > 0)).toBe(true)
    expect(statuses).toContainEqual(
      expect.objectContaining({ paused: true, reason: { _tag: "PausedByUser" } }),
    )
    expect(statuses.at(-1)).toMatchObject({ paused: false })
  })

  test("a watching GUI sees the pause the machine makes on its own (lost forge access)", async () => {
    const statuses = await run(
      ({ scheduler, daemonEvents }) =>
        Effect.gen(function* () {
          const seen = yield* watchSchedulerStatuses(daemonEvents)
          yield* scheduler.wake(P)
          yield* waitUntil(
            "the GUI saw the pause",
            Effect.sync(() => seen.at(-1)?.paused === true),
          )
          return seen
        }),
      {
        tasks: 1,
        claimsOnItsOwn: true,
        syncPullRequests: () => Effect.fail(new ForgeNotConnected()),
      },
    )
    expect(statuses.at(-1)).toMatchObject({ paused: true, review: { _tag: "Paused" } })
  })

  test("on its own: a wake starts ready tasks; an ended attempt starts the next", async () => {
    const result = await run(
      ({ scheduler, finish, started }) =>
        Effect.gen(function* () {
          yield* scheduler.wake(P)
          yield* waitForStarts(started, 1)
          const first = [...started]
          yield* finish(
            T(1),
            Exit.succeed({ _tag: "Verified", branch: "b", head: "h", pullRequest: PULL_REQUEST }),
          )
          yield* waitForStarts(started, 2)
          return { first, next: [...started] }
        }),
      { parallel: 1, tasks: 2, claimsOnItsOwn: true },
    )
    expect(result.first).toEqual([T(1)])
    expect(result.next).toEqual([T(1), T(2)])
  })

  test("a device error (git) releases the task and pauses the project; it never fails the task", async () => {
    const result = await run(
      ({ scheduler, store, finish }) =>
        Effect.gen(function* () {
          const err = Exit.fail(
            new GitError({ command: "git fetch", exitCode: 128, stderr: "no forge" }),
          )
          const seen = []
          for (let i = 0; i < 4; i++) {
            yield* scheduler.resume(P)
            yield* scheduler.claimAndStartReadyTasks(P)
            yield* finish(T(1), err)
            seen.push(yield* statusOf(store, 1))
          }
          return { seen, status: yield* scheduler.status(P) }
        }),
      { tasks: 1 },
    )
    expect(result.seen.map((s) => [s.status, s.attempts])).toEqual([
      ["planned", 1],
      ["planned", 2],
      ["planned", 3],
      ["planned", 4],
    ])
    expect(result.status).toMatchObject({
      paused: true,
      reason: expect.objectContaining({ errorCode: "GitError" }),
    })
  })

  test("a device error stops the attempt whose agent has not started; the agent at work runs on", async () => {
    const result = await run(
      ({ scheduler, store, finish }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          yield* store.applyChange(
            P,
            { type: "task.started", payload: { task: T(3), attempt: 1 } },
            me,
          )
          yield* finish(
            T(1),
            Exit.fail(new GitError({ command: "git fetch", exitCode: 128, stderr: "no forge" })),
          )
          yield* waitUntil(
            "the attempt with no agent is released",
            Effect.map(
              scheduler.status(P),
              ({ inFlight }) => !inFlight.some((attempt) => attempt.task === T(2)),
            ),
          )
          return {
            stopped: yield* statusOf(store, 2),
            working: yield* statusOf(store, 3),
            status: yield* scheduler.status(P),
          }
        }),
      { parallel: 3 },
    )
    expect(result.stopped).toMatchObject({ status: "planned", note: "stopped" })
    expect(result.working).toMatchObject({ status: "running" })
    expect(result.status).toMatchObject({ paused: true, inFlight: [{ task: T(3) }] })
  })

  test("an expired claim is not claimed again while its attempt still runs", async () => {
    const result = await run(
      ({ scheduler, store, started }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          yield* store.applyChange(
            P,
            { type: "task.started", payload: { task: T(1), attempt: 1 } },
            me,
          )
          yield* store.extendClaim(P, T(1), "1 millis")
          yield* Effect.sleep("20 millis")
          yield* scheduler.claimAndStartReadyTasks(P)
          return [...started]
        }),
      { tasks: 1 },
    )
    expect(result).toEqual([T(1)])
  })

  test("on its own: after an agent error the retry waits for the interval", async () => {
    const result = await run(
      ({ scheduler, finish, started }) =>
        Effect.gen(function* () {
          yield* scheduler.wake(P)
          yield* waitForStarts(started, 1)
          yield* finish(T(1), Exit.fail(new AgentProtocolError({ reason: "broken pipe" })))
          yield* Effect.sleep("50 millis")
          return [...started]
        }),
      { parallel: 1, tasks: 1, claimsOnItsOwn: true },
    )
    expect(result).toEqual([T(1)])
  })

  test("on its own: a round checks the PRs, then starts ready tasks even if the forge did not answer", async () => {
    const seen: Array<string> = []
    const result = await run(
      ({ scheduler, started }) =>
        Effect.gen(function* () {
          yield* scheduler.wake(P)
          yield* waitForStarts(started, 1)
          return { started: [...started], status: yield* scheduler.status(P) }
        }),
      {
        tasks: 1,
        claimsOnItsOwn: true,
        syncPullRequests: () =>
          Effect.suspend(() => {
            seen.push("check PRs")
            return Effect.fail(
              new ForgeApiError({ operation: "list", reason: "timeout", retryable: true }),
            )
          }),
      },
    )
    expect(seen.length).toBeGreaterThanOrEqual(1)
    expect(result.started).toEqual([T(1)])
    expect(result.status.review).toEqual({
      _tag: "ForgeUnreachable",
      reason: expect.stringContaining("timeout"),
      secondsToNextTry: 3600,
    })
  })

  test("on its own: a lost forge access pauses the project and starts no task", async () => {
    const result = await run(
      ({ scheduler, started }) =>
        Effect.gen(function* () {
          yield* scheduler.wake(P)
          yield* waitUntil(
            "the project is paused",
            Effect.map(scheduler.status(P), ({ paused }) => paused),
          )
          return { started: [...started], status: yield* scheduler.status(P) }
        }),
      {
        tasks: 1,
        claimsOnItsOwn: true,
        syncPullRequests: () => Effect.fail(new ForgeNotConnected()),
      },
    )
    expect(result.started).toEqual([])
    expect(result.status).toMatchObject({ paused: true, review: { _tag: "Paused" } })
  })

  const RESETS_AT = DateTime.makeUnsafe("2999-01-01T00:00:00Z")
  const usageLimitReached = (resetsAt?: DateTime.Utc) =>
    Exit.fail(
      new AgentUsageLimitReached({
        reason: "weekly limit",
        ...(resetsAt === undefined ? {} : { resetsAt }),
      }),
    )

  test("a usage limit: no task starts until it resets, the project is not paused, and resume tries now", async () => {
    const result = await run(
      ({ scheduler, store, finish }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          yield* finish(T(1), usageLimitReached(RESETS_AT))
          const startedWhileWaiting = yield* scheduler.claimAndStartReadyTasks(P)
          const waiting = yield* scheduler.status(P)
          const resumed = yield* scheduler.resume(P)
          const startedAfterResume = yield* scheduler.claimAndStartReadyTasks(P)
          const task = yield* store.task(P, T(1))
          return { startedWhileWaiting, waiting, resumed, startedAfterResume, task }
        }),
      { tasks: 1 },
    )
    expect(result.startedWhileWaiting).toBe(0)
    expect(result.waiting).toMatchObject({
      paused: false,
      usageLimitWait: { triesAgainAt: RESETS_AT },
    })
    expect(result.resumed.usageLimitWait).toBeUndefined()
    expect(result.startedAfterResume).toBe(1)
    expect(result.task.failedAttempts).toBe(0)
  })

  test("a usage limit whose reset time has passed: tasks start again after the shortest wait", async () => {
    const statusAfterWait = await run(
      ({ scheduler, finish }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          yield* finish(T(1), usageLimitReached(DateTime.makeUnsafe(0)))
          yield* waitUntil(
            "a task started again",
            Effect.map(scheduler.claimAndStartReadyTasks(P), (count) => count === 1),
          )
          return yield* scheduler.status(P)
        }),
      { tasks: 1, shortestUsageLimitWait: "20 millis" },
    )
    expect(statusAfterWait.usageLimitWait).toBeUndefined()
  })

  test("a usage limit with no reset time waits 30 minutes, and a second one never makes it shorter", async () => {
    const minutesToWait = await run(
      ({ scheduler, finish }) =>
        Effect.gen(function* () {
          yield* scheduler.claimAndStartReadyTasks(P)
          yield* finish(T(1), usageLimitReached())
          yield* finish(T(2), usageLimitReached(DateTime.makeUnsafe(0)))
          const { usageLimitWait } = yield* scheduler.status(P)
          const now = yield* DateTime.now
          return usageLimitWait === undefined
            ? 0
            : (usageLimitWait.triesAgainAt.epochMilliseconds - now.epochMilliseconds) / 60_000
        }),
      { tasks: 2 },
    )
    expect(Math.round(minutesToWait)).toBe(30)
  })

  test("reasonOf: the tag, and the text when there is one", () => {
    expect(reasonOf(new ForgeNotConnected())).toBe("ForgeNotConnected")
    expect(reasonOf(new AgentProtocolError({ reason: "broken pipe" }))).toBe(
      "AgentProtocolError: broken pipe",
    )
    expect(reasonOf(new GitError({ command: "git fetch", exitCode: 128, stderr: "no repo" }))).toBe(
      "GitError: no repo",
    )
    expect(reasonOf("boom")).toBe("boom")
  })
})
