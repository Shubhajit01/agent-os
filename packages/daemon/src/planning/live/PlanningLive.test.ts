import { describe, expect, test } from "bun:test"
import {
  type Agent,
  type AgentId,
  type AgentLaunch,
  type AgentName,
  type AgentWork,
  type AutonomyLevel,
  type Contract,
  DEFAULT_AGENT_MODEL_SETTINGS,
  type DeviceId,
  InvalidPlan,
  type PlanDraft,
  type PlanningProgress,
  type PlanTaskKey,
  type ProjectId,
  ProjectNotFound,
  type RepoPath,
  type RequirementId,
  type RequirementText,
  type RequirementVersion,
  type SmallWork,
  type TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Deferred, Effect, Fiber, Layer, Stream } from "effect"
import { TestClock } from "effect/testing"
import { AgentNotFound, Agents } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { Permissions } from "../../permission/index.ts"
import { Projects } from "../../project/index.ts"
import { Spending } from "../../spending/index.ts"
import {
  DaemonEvents,
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { ChangeManager } from "../ChangeManager.ts"
import { Planner } from "../Planner.ts"
import { Planning } from "../Planning.ts"
import { ChangeManagerLive } from "./ChangeManagerLive.ts"
import { LONGEST_PLANNING_TURN, PlanningLive } from "./PlanningLive.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const R = `req_${ulid(2)}` as RequirementId
const DEVICE = `dmn_${ulid(9)}` as DeviceId
const me = { kind: "daemon", id: DEVICE } as const
const launch: AgentLaunch = { _tag: "Acp", command: "fake-agent", args: [] }
const agent: Agent = {
  id: `agt_${ulid(3)}` as AgentId,
  name: "claude" as AgentName,
  launch,
  adapterName: "fake-agent",
  adapterVersion: "1.0.0",
  addedAt: DateTime.makeUnsafe(0),
  isDefault: true,
  modelSettings: DEFAULT_AGENT_MODEL_SETTINGS,
}
/** Facts for a test task: it provides `rpc:<key>`, and needs `rpc:<dep>` for each dependency. */
const facts = (key: string, dependsOn: ReadonlyArray<string> = []) => ({
  provides: [`rpc:${key}` as Contract],
  needs: dependsOn.map((d) => (d.includes(":") ? d : `rpc:${d}`) as Contract),
  uses: [],
  alters: [],
  writes: [`${key}.ts` as RepoPath],
})
const task = (key: string, dependsOn: ReadonlyArray<string> = []) => ({
  key: key as PlanTaskKey,
  title: `Task ${key}`,
  instructions: `Do ${key}`,
  acceptanceCriteria: [`${key} done`],
  ...facts(key, dependsOn),
})

type Answer = PlanDraft | InvalidPlan

/**
 * Runs before the fake Planner answers: the tests set it to hold the agent turn open, or to
 * write in the Store while the turn runs.
 */
interface Hooks {
  duringPlan?: Effect.Effect<void, unknown>
}

const run = <A, E>(
  answer: Answer | ReadonlyArray<Answer>,
  body: Effect.Effect<A, E, Planning | ProjectStateStore | ChangeManager | DaemonEvents>,
  options: {
    readonly noAgent?: boolean
    readonly hooks?: Hooks
    readonly autonomy?: AutonomyLevel
  } = {},
) => {
  const answers = Array.isArray(answer) ? [...answer] : [answer as Answer]
  const calls: Array<Parameters<Planner["Service"]["askAgentForTasks"]>[0]> = []
  const runs: Array<{ agent: AgentName; work: AgentWork }> = []
  return body.pipe(
    Effect.provide(
      PlanningLive.pipe(
        Layer.provideMerge(ChangeManagerLive),
        Layer.provideMerge(ProjectStateStoreSqlite),
        Layer.provide([
          Layer.succeed(Planner, {
            askAgentForTasks: (input) =>
              Effect.gen(function* () {
                calls.push(input)
                const during = options.hooks?.duringPlan
                if (during !== undefined) yield* Effect.orDie(during)
                const next = (answers.length > 1 ? answers.shift() : answers[0]) as Answer
                return next instanceof InvalidPlan ? yield* next : next
              }),
          }),
          Layer.mock(Spending)({
            recorderForNewRun: ({ agent, work }) =>
              Effect.sync(() => {
                runs.push({ agent, work })
                return () => Effect.void
              }),
          }),
          Layer.mock(Permissions)({
            autonomyOf: () => Effect.succeed(options.autonomy ?? "Balanced"),
          }),
          Layer.mock(Agents)({
            default: options.noAgent
              ? Effect.fail(new AgentNotFound({ agent: "default" }))
              : Effect.succeed(agent),
          }),
          Layer.mock(Projects)({
            get: (id) =>
              id === P
                ? Effect.succeed({
                    id,
                    name: "app",
                    path: "/work/app",
                    forge: undefined,
                    status: "ok",
                  })
                : Effect.fail(new ProjectNotFound({ project: id })),
          }),
          IdGeneratorSeeded(1),
          Layer.succeed(DeviceIdentity, {
            deviceId: DEVICE,
            name: "test",
            createdAt: new Date(0),
          }),
        ]),
        Layer.provide(makeStateDatabaseForTests()),
        Layer.provide(BunServices.layer),
      ),
    ),
    Effect.map((result) => ({ result, calls, runs })),
    Effect.runPromise,
  )
}

/** Requirement `id` (default R): created, and locked unless `lock` is false. */
const requirement = (lock = true, id: RequirementId = R, smallWork?: SmallWork) =>
  Effect.gen(function* () {
    const s = yield* ProjectStateStore
    yield* s.applyChange(
      P,
      {
        type: "requirement.created",
        payload: { requirement: id, text: "Login" as RequirementText },
      },
      me,
    )
    if (!lock) return
    yield* s.applyChange(
      P,
      {
        type: "requirement.shaped",
        payload: {
          requirement: id,
          structured: {
            goal: "g",
            acceptanceCriteria: smallWork === undefined ? [] : ["it works"],
            constraints: [],
            outOfScope: [],
            ...(smallWork === undefined ? {} : { smallWork }),
          },
        },
      },
      me,
    )
    yield* s.applyChange(P, { type: "requirement.locked", payload: { requirement: id } }, me)
  })

describe("PlanningLive", () => {
  test("small work: the form becomes one ready task, and no agent plans", async () => {
    const { result, calls, runs } = await run(
      { tasks: [task("not-used")] },
      Effect.gen(function* () {
        yield* requirement(true, R, { taskTitle: "Fix the login text", files: ["src/login.ts"] })
        const tasks = yield* (yield* Planning).planRequirement(P, R)
        const s = yield* ProjectStateStore
        return {
          tasks: tasks.map(({ spec }) => [spec.title, spec.writes, spec.acceptanceCriteria]),
          status: (yield* s.requirement(P, R)).status,
          ready: (yield* s.readyTasks(P)).length,
        }
      }),
    )
    expect(result).toEqual({
      tasks: [["Fix the login text", ["src/login.ts"], ["it works"]]],
      status: "planned",
      ready: 1,
    })
    expect(calls).toEqual([])
    expect(runs).toEqual([])
  })

  test("small work while an unfinished task provides a contract: the agent plans", async () => {
    const other = `req_${ulid(4)}` as RequirementId
    const { calls } = await run(
      [{ tasks: [task("api")] }, { tasks: [task("ui")] }],
      Effect.gen(function* () {
        const planning = yield* Planning
        yield* requirement(true, other)
        yield* planning.planRequirement(P, other)
        yield* requirement(true, R, { taskTitle: "Fix the login text", files: ["src/login.ts"] })
        yield* planning.planRequirement(P, R)
      }),
    )
    expect(calls.map((call) => call.requirement.id)).toEqual([other, R])
  })

  test("Careful: the plan waits for the user's approval; approvePlan lets its tasks start", async () => {
    const { result } = await run(
      { tasks: [task("api")] },
      Effect.gen(function* () {
        yield* requirement()
        const p = yield* Planning
        const s = yield* ProjectStateStore
        const tooEarly = yield* Effect.flip(p.approvePlan(P, R))
        yield* p.planRequirement(P, R)
        const waiting = {
          status: (yield* s.requirement(P, R)).status,
          ready: (yield* s.readyTasks(P)).length,
        }
        const approved = yield* p.approvePlan(P, R)
        const again = yield* Effect.flip(p.approvePlan(P, R))
        return {
          tooEarly: tooEarly._tag,
          waiting,
          approved: approved.status,
          ready: (yield* s.readyTasks(P)).length,
          again: again._tag,
        }
      }),
      { autonomy: "Careful" },
    )
    expect(result).toEqual({
      tooEarly: "PlanNotWaitingForApproval",
      waiting: { status: "waiting_for_approval", ready: 0 },
      approved: "planned",
      ready: 1,
      again: "PlanNotWaitingForApproval",
    })
  })

  test("plan: the default agent plans in the repo; tasks and edges stored; requirement planned", async () => {
    const draft = { tasks: [task("api"), task("ui", ["api"]), task("docs", ["api", "ui"])] }
    const { result, calls, runs } = await run(
      draft,
      Effect.gen(function* () {
        yield* requirement()
        const p = yield* Planning
        const tasks = yield* p.planRequirement(P, R)
        const s = yield* ProjectStateStore
        return {
          tasks,
          listed: yield* p.tasks(P),
          status: (yield* s.requirement(P, R)).status,
        }
      }),
    )
    expect(calls.map((c) => [c.launch, c.repo, c.requirement.id])).toEqual([
      [launch, "/work/app", R],
    ])
    expect(runs).toEqual([{ agent: agent.name, work: { _tag: "Planning", requirement: R } }])
    const [api, ui, docs] = result.tasks
    if (api === undefined || ui === undefined || docs === undefined) throw new Error("3 tasks")
    expect(result.tasks.map((t) => [t.spec.title, t.status, t.requirementId])).toEqual([
      ["Task api", "planned", R],
      ["Task ui", "planned", R],
      ["Task docs", "planned", R],
    ])
    expect(api.spec).toEqual({
      title: "Task api",
      instructions: "Do api",
      acceptanceCriteria: ["api done"],
      ...facts("api"),
    })
    expect(api.dependsOn).toEqual([])
    expect(ui.dependsOn).toEqual([api.id])
    expect([...docs.dependsOn].sort()).toEqual([api.id, ui.id].sort())
    expect(result.listed.map((t) => t.id).sort()).toEqual(result.tasks.map((t) => t.id).sort())
    expect(result.status).toBe("planned")
  })

  test("only a locked requirement: a draft or a planned one is RequirementNotLocked", async () => {
    const { result, calls } = await run(
      { tasks: [task("t1")] },
      Effect.gen(function* () {
        const p = yield* Planning
        yield* requirement(false)
        const draft = yield* Effect.flip(p.planRequirement(P, R))
        return { draft }
      }),
    )
    expect(result.draft).toMatchObject({ _tag: "RequirementNotLocked", status: "draft" })
    expect(calls).toEqual([])

    const again = await run(
      { tasks: [task("t1")] },
      Effect.gen(function* () {
        const p = yield* Planning
        yield* requirement()
        yield* p.planRequirement(P, R)
        return yield* Effect.flip(p.planRequirement(P, R))
      }),
    )
    expect(again.result).toMatchObject({ _tag: "RequirementNotLocked", status: "planned" })
    expect(again.calls.length).toBe(1)
  })

  test("errors before any write: unknown project, unknown requirement, no agent, InvalidPlan", async () => {
    const unknown = `prj_${ulid(7)}` as ProjectId
    const cases = await Promise.all([
      run(
        { tasks: [task("t1")] },
        Effect.gen(function* () {
          return yield* Effect.flip((yield* Planning).planRequirement(unknown, R))
        }),
      ),
      run(
        { tasks: [task("t1")] },
        Effect.gen(function* () {
          return yield* Effect.flip((yield* Planning).planRequirement(P, R))
        }),
      ),
      run(
        { tasks: [task("t1")] },
        Effect.gen(function* () {
          yield* requirement()
          return yield* Effect.flip((yield* Planning).planRequirement(P, R))
        }),
        { noAgent: true },
      ),
      run(
        new InvalidPlan({ reason: "cycle between t1, t2" }),
        Effect.gen(function* () {
          yield* requirement()
          return yield* Effect.flip((yield* Planning).planRequirement(P, R))
        }),
      ),
    ])
    expect(cases.map((c) => c.result._tag)).toEqual([
      "ProjectNotFound",
      "RequirementNotFound",
      "AgentNotFound",
      "InvalidPlan",
    ])
  })

  test("open work: needs met by another requirement's open task give a cross edge", async () => {
    const R2 = `req_${ulid(4)}` as RequirementId
    const R3 = `req_${ulid(5)}` as RequirementId
    const O = `tsk_${ulid(8)}` as TaskId
    const { result, calls } = await run(
      { tasks: [task("ui", ["service:RunLog"])] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        yield* requirement(true, R2)
        yield* requirement(true, R3)
        yield* s.applyChange(
          P,
          {
            type: "task.planned",
            payload: {
              task: O,
              requirement: R2,
              version: 1 as RequirementVersion,
              spec: {
                title: "RunLog",
                instructions: "",
                acceptanceCriteria: [],
                ...facts("runlog"),
                provides: ["service:RunLog" as Contract],
              },
            },
          },
          me,
        )
        yield* requirement()
        return yield* (yield* Planning).planRequirement(P, R)
      }),
    )
    expect(result[0]?.dependsOn).toEqual([O])
    expect(calls[0]?.openWork.tasks.map((t) => [t.key, [...t.spec.provides]] as const)).toEqual([
      [O, ["service:RunLog" as Contract]],
    ])
    // R2 is planned now; R3 is locked and not planned: a hint.
    expect(calls[0]?.openWork.requirements.map((r) => r.id)).toEqual([R3])
  })
})

const OLD = `req_${ulid(4)}` as RequirementId
const WAITING_REQUIREMENT = `req_${ulid(5)}` as RequirementId
const OLD_AUTH = `tsk_${ulid(7)}` as TaskId
const WAITING = `tsk_${ulid(8)}` as TaskId

const plannedTask = (id: TaskId, requirementId: RequirementId, key: string, needs: Array<string>) =>
  Effect.gen(function* () {
    const s = yield* ProjectStateStore
    yield* s.applyChange(
      P,
      {
        type: "task.planned",
        payload: {
          task: id,
          requirement: requirementId,
          version: 1 as RequirementVersion,
          spec: { title: key, instructions: "", acceptanceCriteria: [], ...facts(key, needs) },
        },
      },
      me,
    )
  })

/** Starts a change of `old`, shapes it and locks it: the unfinished work of `old` is discarded. */
const lockedChangeOf = (old: RequirementId) =>
  Effect.gen(function* () {
    const s = yield* ProjectStateStore
    const changes = yield* ChangeManager
    const change = yield* changes.startChange(P, old, "Login by link" as RequirementText)
    yield* s.applyChange(
      P,
      {
        type: "requirement.shaped",
        payload: {
          requirement: change.id,
          structured: { goal: "link", acceptanceCriteria: [], constraints: [], outOfScope: [] },
        },
      },
      me,
    )
    yield* s.transaction(
      Effect.gen(function* () {
        yield* s.applyChange(
          P,
          { type: "requirement.locked", payload: { requirement: change.id } },
          me,
        )
        yield* changes.discardWorkOfReplacedRequirement(P, yield* s.requirement(P, change.id))
      }),
    )
    return change.id
  })

/** OLD has OLD_AUTH (provides rpc:auth); WAITING of another requirement waits for it. */
const oldRequirementWithAWaitingTask = Effect.gen(function* () {
  const s = yield* ProjectStateStore
  yield* requirement(true, OLD)
  yield* requirement(true, WAITING_REQUIREMENT)
  yield* plannedTask(OLD_AUTH, OLD, "auth", [])
  yield* plannedTask(WAITING, WAITING_REQUIREMENT, "billing", ["auth"])
  yield* s.applyChange(P, { type: "task.edge.added", payload: { from: WAITING, to: OLD_AUTH } }, me)
})

/** A change of OLD is locked: OLD_AUTH is discarded. Returns the change. */
const lockedChangeOfOldWithAWaitingTask = Effect.gen(function* () {
  yield* oldRequirementWithAWaitingTask
  return yield* lockedChangeOf(OLD)
})

const endTask = (id: TaskId, how: "done" | "failed") =>
  Effect.gen(function* () {
    const s = yield* ProjectStateStore
    yield* s.claim(P, id, "10 minutes")
    yield* s.applyChange(
      P,
      how === "done"
        ? { type: "task.done", payload: { task: id, result: { kind: "no-change", note: "" } } }
        : { type: "task.failed", payload: { task: id, note: "checks failed" } },
      me,
    )
  })

describe("PlanningLive: a replacement (slice 8)", () => {
  test("the planner gets the replacement; the waiting task waits for the new provider", async () => {
    const { result, calls } = await run(
      { tasks: [task("auth")] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        const change = yield* lockedChangeOfOldWithAWaitingTask
        const planned = yield* (yield* Planning).planRequirement(P, change)
        return { planned, waiting: yield* s.task(P, WAITING) }
      }),
    )
    expect(calls[0]?.replacement?.replaced.id).toBe(OLD)
    expect(calls[0]?.replacement?.contractsToProvideAgain).toEqual([
      { contract: "rpc:auth" as Contract, neededBy: [WAITING] },
    ])
    const [newAuth] = result.planned
    if (newAuth === undefined) throw new Error("one task")
    expect(result.waiting.dependsOn).toEqual([newAuth.id])
  })

  test("a plan that does not provide the contract again: InvalidPlan, nothing stored", async () => {
    const { result } = await run(
      { tasks: [task("other")] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        const change = yield* lockedChangeOfOldWithAWaitingTask
        const error = yield* Effect.flip((yield* Planning).planRequirement(P, change))
        return {
          error,
          waiting: yield* s.task(P, WAITING),
          status: (yield* s.requirement(P, change)).status,
        }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "InvalidPlan" })
    expect(result.waiting.dependsOn).toEqual([OLD_AUTH])
    expect(result.status).toBe("locked")
  })
})

describe("PlanningLive: how the last plan goes", () => {
  test("the agent plans, then the tasks are there; a watching GUI gets both", async () => {
    const hooks: Hooks = {}
    const { result } = await run(
      { tasks: [task("t1"), task("t2")] },
      Effect.gen(function* () {
        yield* requirement()
        const planning = yield* Planning
        const progressEvents = yield* (yield* DaemonEvents).subscribe.pipe(
          Stream.filter((event) => event._tag === "PlanningProgressChanged"),
          Stream.map((event) => event.progress._tag),
          Stream.take(2),
          Stream.runCollect,
          Effect.forkChild({ startImmediately: true }),
        )
        let whileTheAgentPlans: ReadonlyArray<PlanningProgress> = []
        hooks.duringPlan = Effect.map(planning.planningProgress(P), (progress) => {
          whileTheAgentPlans = progress
        })
        const before = yield* planning.planningProgress(P)
        yield* planning.planRequirement(P, R)
        return {
          before,
          whileTheAgentPlans,
          after: yield* planning.planningProgress(P),
          events: yield* Fiber.join(progressEvents),
        }
      }),
      { hooks },
    )
    expect(result.before).toEqual([])
    expect(result.whileTheAgentPlans).toMatchObject([{ _tag: "AgentPlans", requirement: R }])
    expect(result.after).toEqual([{ _tag: "TasksPlanned", requirement: R, taskCount: 2 }])
    expect(result.events).toEqual(["AgentPlans", "TasksPlanned"])
  })

  test("a plan that failed keeps its reason until the next plan", async () => {
    const { result } = await run(
      [new InvalidPlan({ reason: "no tasks" }), { tasks: [task("t1")] }],
      Effect.gen(function* () {
        yield* requirement()
        const planning = yield* Planning
        yield* Effect.flip(planning.planRequirement(P, R))
        const afterFailure = yield* planning.planningProgress(P)
        yield* planning.planRequirement(P, R)
        return { afterFailure, afterNextPlan: yield* planning.planningProgress(P) }
      }),
    )
    expect(result.afterFailure).toEqual([
      { _tag: "PlanningFailed", requirement: R, errorCode: "InvalidPlan", message: "no tasks" },
    ])
    expect(result.afterNextPlan).toMatchObject([{ _tag: "TasksPlanned" }])
  })

  test("the user cancels the requirement while the agent hangs: the plan stops, the next one can run", async () => {
    const R2 = `req_${ulid(4)}` as RequirementId
    const hooks: Hooks = {}
    const { result } = await run(
      { tasks: [task("t1")] },
      Effect.gen(function* () {
        yield* requirement()
        yield* requirement(true, R2)
        const planning = yield* Planning
        const changes = yield* ChangeManager
        hooks.duringPlan = Effect.andThen(changes.cancel(P, R), Effect.never)
        const error = yield* Effect.flip(planning.planRequirement(P, R))
        delete hooks.duringPlan
        const progress = yield* planning.planningProgress(P)
        return { error, progress, next: yield* planning.planRequirement(P, R2) }
      }),
      { hooks },
    )
    expect(result.error).toMatchObject({ _tag: "RequirementNotLocked", status: "cancelled" })
    expect(result.progress).toEqual([{ _tag: "PlanningStopped", requirement: R }])
    expect(result.next.length).toBe(1)
  }, 2_000)

  test("an agent that hangs: the plan fails at the time limit", async () => {
    const hooks: Hooks = {}
    const { result } = await run(
      { tasks: [task("t1")] },
      Effect.gen(function* () {
        yield* requirement()
        const planning = yield* Planning
        const started = yield* Deferred.make<void>()
        hooks.duringPlan = Effect.andThen(Deferred.succeed(started, undefined), Effect.never)
        const plan = yield* Effect.forkChild(Effect.flip(planning.planRequirement(P, R)))
        yield* Deferred.await(started)
        yield* TestClock.adjust(LONGEST_PLANNING_TURN)
        yield* Fiber.join(plan)
        return yield* planning.planningProgress(P)
      }).pipe(Effect.provide(TestClock.layer())),
      { hooks },
    )
    expect(result).toEqual([
      {
        _tag: "PlanningFailed",
        requirement: R,
        errorCode: "AgentProtocolError",
        message: "the agent did not finish the plan in 30 minutes",
      },
    ])
  }, 2_000)

  test("a crash while planning keeps its text", async () => {
    const hooks: Hooks = { duringPlan: Effect.die(new Error("no memory")) }
    const { result } = await run(
      { tasks: [task("t1")] },
      Effect.gen(function* () {
        yield* requirement()
        const planning = yield* Planning
        yield* Effect.exit(planning.planRequirement(P, R))
        return yield* planning.planningProgress(P)
      }),
      { hooks },
    )
    expect(result).toMatchObject([{ errorCode: "Defect", message: "Error: no memory" }])
  })
})

describe("PlanningLive: one plan per project at a time", () => {
  test("a second plan in the project while one runs: PlanInProgress at once; one DAG", async () => {
    const R2 = `req_${ulid(4)}` as RequirementId
    const hooks: Hooks = {}
    const { result, calls } = await run(
      { tasks: [task("t1"), task("t2", ["t1"])] },
      Effect.gen(function* () {
        yield* requirement()
        const p = yield* Planning
        const started = yield* Deferred.make<void>()
        const finish = yield* Deferred.make<void>()
        hooks.duringPlan = Effect.andThen(
          Deferred.succeed(started, undefined),
          Deferred.await(finish),
        )
        const first = yield* Effect.forkChild(p.planRequirement(P, R))
        yield* Deferred.await(started)
        const second = yield* Effect.flip(p.planRequirement(P, R))
        yield* requirement(true, R2)
        const otherRequirement = yield* Effect.flip(p.planRequirement(P, R2))
        yield* Deferred.succeed(finish, undefined)
        const planned = yield* Fiber.join(first)
        delete hooks.duringPlan
        const third = yield* Effect.flip(p.planRequirement(P, R))
        return {
          second,
          otherRequirement,
          planned: planned.length,
          third,
          stored: (yield* p.tasks(P)).length,
        }
      }),
      { hooks },
    )
    expect(result.second).toMatchObject({ _tag: "PlanInProgress", project: P })
    expect(result.otherRequirement).toMatchObject({ _tag: "PlanInProgress", project: P })
    expect(result.planned).toBe(2)
    expect(result.third).toMatchObject({ _tag: "RequirementNotLocked", status: "planned" })
    expect(result.stored).toBe(2)
    expect(calls.length).toBe(1)
  })

  test("the lock ends with the plan: after InvalidPlan the user can plan again", async () => {
    const { result } = await run(
      [new InvalidPlan({ reason: "no tasks" }), { tasks: [task("t1")] }],
      Effect.gen(function* () {
        yield* requirement()
        const p = yield* Planning
        const first = yield* Effect.flip(p.planRequirement(P, R))
        const second = yield* p.planRequirement(P, R)
        return { first, second: second.length }
      }),
    )
    expect(result.first).toMatchObject({ _tag: "InvalidPlan" })
    expect(result.second).toBe(1)
  })

  test("the lock ends when the plan is interrupted (daemon shutdown, client gone)", async () => {
    const hooks: Hooks = {}
    const { result } = await run(
      { tasks: [task("t1")] },
      Effect.gen(function* () {
        yield* requirement()
        const p = yield* Planning
        const started = yield* Deferred.make<void>()
        hooks.duringPlan = Effect.andThen(Deferred.succeed(started, undefined), Effect.never)
        const first = yield* Effect.forkChild(p.planRequirement(P, R))
        yield* Deferred.await(started)
        yield* Fiber.interrupt(first)
        delete hooks.duringPlan
        const again = yield* p.planRequirement(P, R)
        return { again: again.length }
      }),
      { hooks },
    )
    expect(result.again).toBe(1)
  })

  test("re-check in the transaction: planned by another writer during the turn, nothing stored", async () => {
    const hooks: Hooks = {}
    const { result } = await run(
      { tasks: [task("t1"), task("t2")] },
      Effect.gen(function* () {
        yield* requirement()
        const s = yield* ProjectStateStore
        const other = `tsk_${ulid(8)}` as TaskId
        hooks.duringPlan = s.applyChange(
          P,
          {
            type: "task.planned",
            payload: {
              task: other,
              requirement: R,
              version: 1 as RequirementVersion,
              spec: { title: "Other", instructions: "", acceptanceCriteria: [], ...facts("other") },
            },
          },
          me,
        )
        const error = yield* Effect.flip((yield* Planning).planRequirement(P, R))
        return { error, tasks: (yield* s.tasks(P)).map((t) => t.id), other }
      }),
      { hooks },
    )
    expect(result.error).toMatchObject({ _tag: "RequirementNotLocked", status: "planned" })
    expect(result.tasks).toEqual([result.other])
  })

  test("V1 again in the transaction: a provider added during the turn, nothing stored", async () => {
    const R2 = `req_${ulid(4)}` as RequirementId
    const hooks: Hooks = {}
    const { result } = await run(
      { tasks: [task("t1"), task("t2", ["t1"])] },
      Effect.gen(function* () {
        yield* requirement(true, R2)
        yield* requirement()
        const s = yield* ProjectStateStore
        const other = `tsk_${ulid(8)}` as TaskId
        hooks.duringPlan = s.applyChange(
          P,
          {
            type: "task.planned",
            payload: {
              task: other,
              requirement: R2,
              version: 1 as RequirementVersion,
              spec: { title: "Other", instructions: "", acceptanceCriteria: [], ...facts("t1") },
            },
          },
          me,
        )
        const error = yield* Effect.flip((yield* Planning).planRequirement(P, R))
        return {
          error,
          tasks: (yield* s.tasks(P)).map((t) => t.id),
          other,
          status: (yield* s.requirement(P, R)).status,
        }
      }),
      { hooks },
    )
    expect(result.error).toMatchObject({ _tag: "InvalidPlan" })
    expect((result.error as { reason: string }).reason).toContain("rpc:t1 has two providers")
    expect(result.tasks).toEqual([result.other])
    expect(result.status).toBe("locked")
  })
})

describe("PlanningLive: a change of a change, a failed provider, an old path (slice 8)", () => {
  test("a change of a change never planned: the newest plan provides it, the waiting task moves", async () => {
    const { result, calls } = await run(
      { tasks: [task("auth")] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        const firstChange = yield* lockedChangeOfOldWithAWaitingTask
        const secondChange = yield* lockedChangeOf(firstChange)
        const planned = yield* (yield* Planning).planRequirement(P, secondChange)
        return { planned, waiting: yield* s.task(P, WAITING) }
      }),
    )
    expect(calls[0]?.replacement?.contractsToProvideAgain).toEqual([
      { contract: "rpc:auth" as Contract, neededBy: [WAITING] },
    ])
    expect(result.waiting.dependsOn).toEqual(result.planned.map((t) => t.id))
  })

  test("a change of a change never planned: a plan without the contract is InvalidPlan", async () => {
    const { result } = await run(
      { tasks: [task("other")] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        const firstChange = yield* lockedChangeOfOldWithAWaitingTask
        const secondChange = yield* lockedChangeOf(firstChange)
        const error = yield* Effect.flip((yield* Planning).planRequirement(P, secondChange))
        return { error, waiting: yield* s.task(P, WAITING) }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "InvalidPlan" })
    expect(result.waiting.dependsOn).toEqual([OLD_AUTH])
  })

  test("cancel of a change never planned while a task waits: RequirementHasDependents", async () => {
    const { result } = await run(
      { tasks: [task("other")] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        const change = yield* lockedChangeOfOldWithAWaitingTask
        const error = yield* Effect.flip((yield* ChangeManager).cancel(P, change))
        return { error, status: (yield* s.requirement(P, change)).status }
      }),
    )
    expect(result.error).toMatchObject({
      _tag: "RequirementHasDependents",
      dependents: [WAITING],
    })
    expect(result.status).toBe("locked")
  })

  test("a failed provider: the change provides it again; the waiting task is ready after it", async () => {
    const { result, calls } = await run(
      { tasks: [task("auth")] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        yield* oldRequirementWithAWaitingTask
        yield* endTask(OLD_AUTH, "failed")
        const change = yield* lockedChangeOf(OLD)
        const [newAuth] = yield* (yield* Planning).planRequirement(P, change)
        if (newAuth === undefined) throw new Error("one task")
        yield* endTask(newAuth.id, "done")
        return {
          waiting: yield* s.task(P, WAITING),
          newAuth: newAuth.id,
          ready: (yield* s.readyTasks(P)).map((t) => t.id),
        }
      }),
    )
    expect(calls[0]?.replacement?.contractsToProvideAgain).toEqual([
      { contract: "rpc:auth" as Contract, neededBy: [WAITING] },
    ])
    expect(result.waiting.dependsOn).toEqual([result.newAuth])
    expect(result.ready).toEqual([WAITING])
  })

  test("an old path through a discarded task makes no cycle: the plan is stored", async () => {
    const OLD_ZETA = `tsk_${ulid(3)}` as TaskId
    const NEEDS_ZETA = `tsk_${ulid(6)}` as TaskId
    const { result } = await run(
      { tasks: [task("auth", ["gamma"]), task("zeta")] },
      Effect.gen(function* () {
        const s = yield* ProjectStateStore
        yield* requirement(true, OLD)
        yield* requirement(true, WAITING_REQUIREMENT)
        yield* plannedTask(OLD_AUTH, OLD, "auth", [])
        yield* plannedTask(WAITING, WAITING_REQUIREMENT, "beta", ["auth"])
        yield* plannedTask(OLD_ZETA, OLD, "zeta", ["beta"])
        yield* plannedTask(NEEDS_ZETA, WAITING_REQUIREMENT, "gamma", ["zeta"])
        for (const [from, to] of [
          [WAITING, OLD_AUTH],
          [OLD_ZETA, WAITING],
          [NEEDS_ZETA, OLD_ZETA],
        ] as const) {
          yield* s.applyChange(P, { type: "task.edge.added", payload: { from, to } }, me)
        }
        const change = yield* lockedChangeOf(OLD)
        const planned = yield* (yield* Planning).planRequirement(P, change)
        return {
          planned: planned.map((t) => t.spec.title),
          waitingFor: (yield* s.task(P, WAITING)).dependsOn.length,
          zetaWaitingFor: (yield* s.task(P, NEEDS_ZETA)).dependsOn.length,
        }
      }),
    )
    expect(result).toEqual({
      planned: ["Task auth", "Task zeta"],
      waitingFor: 1,
      zetaWaitingFor: 1,
    })
  })
})
