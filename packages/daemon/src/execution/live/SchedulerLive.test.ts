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
  type TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Deferred, Effect, Exit, Layer } from "effect"
import { AgentAuthRequired, AgentProtocolError } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ForgeApiError, ForgeNotConnected } from "../../forge/index.ts"
import { GitError } from "../../git/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { PullRequestSync } from "../PullRequestSync.ts"
import { Scheduler } from "../Scheduler.ts"
import { type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"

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
    readonly finish: (task: TaskId, result: Result) => Effect.Effect<void>
    readonly started: ReadonlyArray<TaskId>
  }) => Effect.Effect<A, E>,
  options: {
    readonly tasks?: number
    readonly parallel?: number
    readonly claimsOnItsOwn?: boolean
    /** The fake PR check of each round; with none, rounds check no PR. */
    readonly syncPullRequests?: PullRequestSync["Service"]["syncPullRequestsOfProject"]
  } = {},
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const runner = yield* makeRunner
      const store = ProjectStateStoreSqlite.pipe(
        Layer.provide(
          Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "t", createdAt: new Date(0) }),
        ),
        Layer.provideMerge(makeStateDatabaseForTests()),
      )
      const layer = makeSchedulerLive({
        claimsOnItsOwn: options.claimsOnItsOwn ?? false,
        checksPullRequestsOnItsOwn: options.syncPullRequests !== undefined,
      }).pipe(
        Layer.provide([
          runner.layer,
          Layer.succeed(PullRequestSync, {
            syncPullRequestsOfProject: options.syncPullRequests ?? (() => Effect.die("unused")),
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
            list: Effect.succeed([]),
          }),
          Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "t", createdAt: new Date(0) }),
        ]),
        Layer.provideMerge(store),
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
        const scheduler = yield* Scheduler
        return yield* body({
          scheduler,
          store: s,
          // Settles the attempt, then waits until the scheduler has applied its end.
          finish: (task, result) =>
            Effect.gen(function* () {
              yield* runner.finish(task, result)
              for (let i = 0; i < 200; i++) {
                const { inFlight } = yield* scheduler.status(P)
                if (!inFlight.some((a) => a.task === task)) return
                yield* Effect.sleep("5 millis")
              }
              return yield* Effect.die(`the attempt of ${task} did not end`)
            }),
          started: runner.started,
        })
      }).pipe(Effect.provide(layer))
    }),
  )

const statusOf = (store: ProjectStateStore["Service"], n: number) =>
  Effect.map(store.task(P, T(n)), (t) => ({ status: t.status, note: t.note, attempts: t.attempts }))

describe("SchedulerLive", () => {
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
      reason: expect.stringContaining("AgentAuthRequired"),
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
        const status = yield* scheduler.pause(P, "the user")
        yield* Effect.sleep("20 millis")
        return {
          status,
          t1: yield* statusOf(store, 1),
          after: yield* scheduler.status(P),
        }
      }),
    )
    expect(result.status).toMatchObject({ paused: true, reason: "the user" })
    expect(result.t1).toMatchObject({ status: "planned", note: "stopped" })
    expect(result.after.inFlight).toEqual([])
  })

  test("on its own: a wake starts ready tasks; an ended attempt starts the next", async () => {
    const result = await run(
      ({ scheduler, finish, started }) =>
        Effect.gen(function* () {
          yield* scheduler.wake(P)
          yield* Effect.sleep("50 millis")
          const first = [...started]
          yield* finish(
            T(1),
            Exit.succeed({ _tag: "Verified", branch: "b", head: "h", pullRequest: PULL_REQUEST }),
          )
          yield* Effect.sleep("50 millis")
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
      reason: expect.stringContaining("GitError"),
    })
  })

  test("on its own: after an agent error the retry waits for the interval", async () => {
    const result = await run(
      ({ scheduler, finish, started }) =>
        Effect.gen(function* () {
          yield* scheduler.wake(P)
          yield* Effect.sleep("50 millis")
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
          yield* Effect.sleep("50 millis")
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
          yield* Effect.sleep("50 millis")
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
