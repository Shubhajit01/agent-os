import { describe, expect, test } from "bun:test"
import type {
  AgentName,
  AgentUsage,
  AgentWork,
  Change,
  DaemonEvent,
  ModelInUse,
  ProjectId,
  RepoPath,
  RequirementId,
  RequirementText,
  RequirementVersion,
  TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Fiber, Layer, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGeneratorLive } from "../../ids/index.ts"
import { ProjectRegistry, ProjectRegistrySqlite } from "../../project/index.ts"
import {
  DaemonEvents,
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { Spending } from "../Spending.ts"
import { SpendingSqlite } from "./SpendingSqlite.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const R = `req_${ulid(1)}` as RequirementId
const T = (n: number) => `tsk_${ulid(n)}` as TaskId
const CLAUDE = "claude" as AgentName
const CODEX = "codex" as AgentName
const DEVICE = `dmn_${ulid(1)}` as never
const SONNET_AT_LOW_EFFORT: ModelInUse = { model: "sonnet", effort: "low", tier: "everyday" }
const UTC = DateTime.zoneMakeNamedUnsafe("UTC")

const chat: AgentWork = { _tag: "RequirementChat", requirement: R }
const attempt = (n: number): AgentWork => ({
  _tag: "TaskAttempt",
  requirement: R,
  task: T(1),
  attempt: n,
})
const dollars = (amount: number, totalTokens = 10): AgentUsage => ({
  totalTokens,
  cost: { amount, currency: "USD" },
})

const run = <A, E>(
  body: Effect.Effect<
    A,
    E,
    Spending | ProjectRegistry | ProjectStateStore | DaemonEvents | SqlClient.SqlClient
  >,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe("2026-12-20T22:00:00Z")))
      yield* (yield* ProjectRegistry).save({
        id: P,
        repo: "/work/p",
        name: "shop",
        createdAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
        forge: { provider: "gitea", url: "http://forge", owner: "me", name: "p", branch: "main" },
      })
      yield* (yield* ProjectStateStore).applyChange(
        P,
        {
          type: "requirement.created",
          payload: { requirement: R, text: "Add login" as RequirementText },
        },
        { kind: "daemon", id: DEVICE },
      )
      return yield* body
    }).pipe(
      Effect.provide(
        SpendingSqlite.pipe(
          Layer.provideMerge(ProjectRegistrySqlite),
          Layer.provideMerge(ProjectStateStoreSqlite),
          Layer.provide([
            IdGeneratorLive,
            Layer.succeed(DeviceIdentity, {
              deviceId: DEVICE,
              name: "test",
              createdAt: new Date(0),
            }),
          ]),
          Layer.provideMerge(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
          Layer.provideMerge(TestClock.layer()),
        ),
      ),
    ),
  )

/** One agent run that reports `usages`, one after the other. */
const agentRun = (work: AgentWork, agent: AgentName, ...usages: ReadonlyArray<AgentUsage>) =>
  Effect.gen(function* () {
    const record = yield* (yield* Spending).recorderForNewRun({ project: P, agent, work })
    yield* Effect.forEach(usages, (usage) => record(usage, SONNET_AT_LOW_EFFORT), { discard: true })
  })

const apply = (change: Change) =>
  Effect.flatMap(ProjectStateStore, (store) =>
    store.applyChange(P, change, { kind: "daemon", id: DEVICE }),
  )

const planTask = (task: TaskId) =>
  Effect.gen(function* () {
    yield* apply({
      type: "requirement.shaped",
      payload: {
        requirement: R,
        structured: { goal: "Login", acceptanceCriteria: ["ok"], constraints: [], outOfScope: [] },
      },
    })
    yield* apply({ type: "requirement.locked", payload: { requirement: R } })
    yield* apply({
      type: "task.planned",
      payload: {
        task,
        requirement: R,
        version: 1 as RequirementVersion,
        spec: {
          title: "Add login",
          instructions: "Add it.",
          acceptanceCriteria: ["ok"],
          provides: [],
          needs: [],
          uses: [],
          alters: [],
          writes: ["src/login.ts" as RepoPath],
        },
      },
    })
  })

const startAttempt = (task: TaskId, number: number) =>
  Effect.gen(function* () {
    yield* (yield* ProjectStateStore).claim(P, task, "5 minutes")
    yield* apply({ type: "task.started", payload: { task, attempt: number } })
  })

describe("SpendingSqlite", () => {
  test("the last usage of a run counts once; failed attempts count too", async () => {
    const spending = await run(
      Effect.gen(function* () {
        yield* agentRun(chat, CLAUDE, dollars(0.1), dollars(0.25))
        yield* agentRun(attempt(1), CLAUDE, dollars(1))
        yield* agentRun(attempt(2), CLAUDE, dollars(2))
        return yield* (yield* Spending).ofProject(P)
      }),
    )
    expect(spending).toEqual({
      requirements: [
        {
          requirement: R,
          total: {
            runs: 3,
            runsWithoutCost: 0,
            tokens: 30,
            costs: [{ currency: "USD", amount: 3.25 }],
          },
          byWork: [
            {
              work: "RequirementChat",
              total: {
                runs: 1,
                runsWithoutCost: 0,
                tokens: 10,
                costs: [{ currency: "USD", amount: 0.25 }],
              },
            },
            {
              work: "TaskAttempt",
              total: {
                runs: 2,
                runsWithoutCost: 0,
                tokens: 20,
                costs: [{ currency: "USD", amount: 3 }],
              },
            },
          ],
        },
      ],
      tasks: [
        {
          task: T(1),
          total: {
            runs: 2,
            runsWithoutCost: 0,
            tokens: 20,
            costs: [{ currency: "USD", amount: 3 }],
          },
          byAttempt: [
            {
              attempt: 1,
              modelInUse: SONNET_AT_LOW_EFFORT,
              total: {
                runs: 1,
                runsWithoutCost: 0,
                tokens: 10,
                costs: [{ currency: "USD", amount: 1 }],
              },
            },
            {
              attempt: 2,
              modelInUse: SONNET_AT_LOW_EFFORT,
              total: {
                runs: 1,
                runsWithoutCost: 0,
                tokens: 10,
                costs: [{ currency: "USD", amount: 2 }],
              },
            },
          ],
        },
      ],
    })
  })

  test("overview: an agent without a cost is counted apart, and nothing is converted", async () => {
    const overview = await run(
      Effect.gen(function* () {
        yield* agentRun(chat, CLAUDE, dollars(0.25))
        yield* agentRun(attempt(1), CODEX, { totalTokens: 500 })
        yield* agentRun(attempt(2), CODEX, {
          totalTokens: 1,
          cost: { amount: 3, currency: "credits" },
        })
        return yield* (yield* Spending).overview("Last7Days", UTC)
      }),
    )
    expect(overview.total).toEqual({
      runs: 3,
      runsWithoutCost: 1,
      tokens: 511,
      costs: [
        { currency: "credits", amount: 3 },
        { currency: "USD", amount: 0.25 },
      ],
    })
    expect(overview.byAgent.map(({ agent }) => agent)).toEqual([CLAUDE, CODEX])
    expect(overview.byWork.map(({ work }) => work)).toEqual(["RequirementChat", "TaskAttempt"])
    expect(overview.byRequirement).toMatchObject([
      { project: P, requirement: R, number: 1, name: "Add login" },
    ])
  })

  test("overview: the failed attempts are a part of the total, and merged tasks are counted", async () => {
    const overview = await run(
      Effect.gen(function* () {
        yield* agentRun(chat, CLAUDE, dollars(0.5))
        yield* planTask(T(1))
        yield* startAttempt(T(1), 1)
        yield* agentRun(attempt(1), CLAUDE, dollars(2))
        yield* apply({ type: "task.attempt.failed", payload: { task: T(1), note: "bad answer" } })
        yield* startAttempt(T(1), 2)
        yield* agentRun(attempt(2), CLAUDE, dollars(1))
        yield* apply({
          type: "task.verified",
          payload: { task: T(1), pullRequest: { title: "feat: login", body: "" } },
        })
        yield* apply({ type: "pr.linked", payload: { task: T(1), pr: 1, url: "http://forge/1" } })
        yield* apply({
          type: "task.done",
          payload: { task: T(1), result: { kind: "merged", commit: "abc" } },
        })
        const spending = yield* Spending
        const now = yield* spending.overview("Last7Days", UTC)
        yield* TestClock.adjust("40 days")
        return { now, later: yield* spending.overview("Last30Days", UTC) }
      }),
    )
    expect(overview.now.total.costs).toEqual([{ currency: "USD", amount: 3.5 }])
    expect(overview.now.failedAttempts).toMatchObject({
      runs: 1,
      costs: [{ currency: "USD", amount: 2 }],
    })
    expect(overview.now.mergedTasks).toBe(1)
    expect(overview.later).toMatchObject({ mergedTasks: 0, failedAttempts: { runs: 0 } })
  })

  test("overview: a day starts at midnight of the reader, and days with no run are there", async () => {
    const tokensPerDay = (timeZone: string) =>
      Effect.gen(function* () {
        const { intervals } = yield* (yield* Spending).overview(
          "Last7Days",
          DateTime.zoneMakeNamedUnsafe(timeZone),
        )
        return intervals.map(({ firstDay, total }) => [firstDay, total.tokens])
      })
    const result = await run(
      Effect.gen(function* () {
        yield* agentRun(chat, CLAUDE, { totalTokens: 5 })
        yield* TestClock.adjust("1 day")
        return { utc: yield* tokensPerDay("UTC"), kolkata: yield* tokensPerDay("Asia/Kolkata") }
      }),
    )
    expect(result.utc).toEqual([
      ["2026-12-15", 0],
      ["2026-12-16", 0],
      ["2026-12-17", 0],
      ["2026-12-18", 0],
      ["2026-12-19", 0],
      ["2026-12-20", 5],
      ["2026-12-21", 0],
    ])
    expect(result.kolkata.at(-2)).toEqual(["2026-12-21", 5])
    expect(result.kolkata.at(-1)).toEqual(["2026-12-22", 0])
  })

  test("overview: 12 months, and a run from before the period is not in it", async () => {
    const overview = await run(
      Effect.gen(function* () {
        yield* agentRun(chat, CLAUDE, dollars(9))
        yield* TestClock.adjust("40 days")
        yield* agentRun(chat, CLAUDE, dollars(1))
        const spending = yield* Spending
        return {
          month: yield* spending.overview("Last30Days", UTC),
          year: yield* spending.overview("Last12Months", UTC),
        }
      }),
    )
    expect(overview.month.total.costs).toEqual([{ currency: "USD", amount: 1 }])
    expect(overview.year.intervals).toHaveLength(12)
    expect(overview.year.intervals.at(-2)).toMatchObject({
      firstDay: "2026-12-01",
      total: { costs: [{ amount: 9 }] },
    })
  })

  test("the spending of a forgotten project stays in the total, with no name", async () => {
    const overview = await run(
      Effect.gen(function* () {
        yield* agentRun(chat, CLAUDE, dollars(1))
        yield* (yield* ProjectRegistry).forget(P)
        return yield* (yield* Spending).overview("Last7Days", UTC)
      }),
    )
    expect(overview.total.costs).toEqual([{ currency: "USD", amount: 1 }])
    expect(overview.byProject).toMatchObject([{ project: P }])
    expect(overview.byProject[0]).not.toHaveProperty("name")
    expect(overview.byRequirement).toEqual([])
  })

  test("a run keeps the model and effort it ran with", async () => {
    const rows = await run(
      Effect.gen(function* () {
        yield* agentRun(chat, CLAUDE, dollars(1))
        const sql = yield* SqlClient.SqlClient
        return yield* sql<{ model_in_use: string }>`SELECT model_in_use FROM agent_runs`
      }),
    )
    expect(rows.map((row) => JSON.parse(row.model_in_use))).toEqual([SONNET_AT_LOW_EFFORT])
  })

  test("each save publishes SpendingChanged", async () => {
    const events = await run(
      Effect.gen(function* () {
        const seen = yield* (yield* DaemonEvents).subscribe.pipe(
          Stream.filter((event: DaemonEvent) => event._tag === "SpendingChanged"),
          Stream.take(2),
          Stream.runCollect,
          Effect.forkChild({ startImmediately: true }),
        )
        yield* agentRun(chat, CLAUDE, dollars(1), dollars(2))
        return yield* Fiber.join(seen)
      }),
    )
    expect(events).toHaveLength(2)
  })
})
