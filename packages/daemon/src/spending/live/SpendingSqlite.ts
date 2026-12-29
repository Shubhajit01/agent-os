import {
  AgentRun,
  AgentRunId,
  AgentUsage,
  AgentWork,
  countMergedTasksIn,
  failedAttemptsIn,
  groupRunsBy,
  intervalStartsOf,
  ModelInUse,
  type ProjectId,
  type RequirementId,
  requirementDisplayName,
  requirementOfWork,
  runsOfAttempts,
  spendingBy,
  spendingByAttempt,
  spendingByWork,
  spendingIntervalsOf,
  spendingTotalOf,
} from "@agent-os/domain"
import { DateTime, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { IdGenerator } from "../../ids/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { json, nullable, row } from "../../sql/index.ts"
import { DaemonEvents, ProjectStateStore, stateError } from "../../state/index.ts"
import { Spending } from "../Spending.ts"

/** The `agent_runs` table: one row per agent session. */
export const AgentRunRow = row({
  ...AgentRun.fields,
  work: json(AgentWork),
  usage: json(AgentUsage),
  modelInUse: nullable(json(ModelInUse)),
})

/**
 * `Spending` on the `agent_runs` table of the state database. The totals are made in memory from
 * the rows of the period: one device has a few thousand runs a year. A forgotten project keeps its
 * rows, because the money is still spent.
 * Needs `SqlClient` (`StateDatabaseSqlite`), `ProjectRegistry`, `ProjectStateStore`,
 * `DaemonEvents` and `IdGenerator`.
 */
export const SpendingSqlite = Layer.effect(
  Spending,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const registry = yield* ProjectRegistry
    const store = yield* ProjectStateStore
    const daemonEvents = yield* DaemonEvents
    const ids = yield* IdGenerator

    const saveRun = SqlSchema.void({
      Request: AgentRunRow,
      execute: (run) =>
        sql`INSERT INTO agent_runs ${sql.insert(run)}
            ON CONFLICT (id) DO UPDATE
            SET usage = excluded.usage, model_in_use = excluded.model_in_use`,
    })
    const runsStartedSince = SqlSchema.findAll({
      Request: Schema.DateTimeUtcFromString,
      Result: AgentRunRow,
      execute: (since) => sql`SELECT * FROM agent_runs WHERE started_at >= ${since}`,
    })
    const runsOfProject = SqlSchema.findAll({
      Request: Schema.String,
      Result: AgentRunRow,
      execute: (project) => sql`SELECT * FROM agent_runs WHERE project = ${project}`,
    })

    const projectNames = Effect.map(
      registry.list,
      (projects) => new Map(projects.map(({ record }) => [record.id, record.name])),
    )

    const numberAndNameOfRequirement = (project: ProjectId, requirement: RequirementId) =>
      store.requirement(project, requirement).pipe(
        Effect.map((row) => ({ number: row.number, name: requirementDisplayName(row) })),
        Effect.catchTag("RequirementNotFound", () => Effect.undefined),
      )

    /** The spending of each requirement that still has a name. */
    const spendingByRequirement = (runs: ReadonlyArray<AgentRun>) =>
      Effect.gen(function* () {
        const projectOf = new Map(runs.map((run) => [requirementOfWork(run.work), run.project]))
        const named = yield* Effect.forEach(
          spendingBy(runs, (run) => requirementOfWork(run.work)),
          ({ key: requirement, total }) => {
            const project = projectOf.get(requirement) as ProjectId
            return Effect.map(numberAndNameOfRequirement(project, requirement), (called) =>
              called === undefined ? [] : [{ project, requirement, ...called, total }],
            )
          },
        )
        return named.flat()
      })

    return Spending.of({
      recorderForNewRun: ({ project, agent, work }) =>
        Effect.gen(function* () {
          const id = AgentRunId.make(yield* ids.make("agentRun"))
          const startedAt = yield* DateTime.now
          return (usage, modelInUse) =>
            saveRun({ id, project, agent, work, startedAt, usage, modelInUse }).pipe(
              Effect.andThen(daemonEvents.publish({ _tag: "SpendingChanged", project })),
              Effect.catch((error) => Effect.logWarning("agent usage not saved", error)),
            )
        }),

      overview: (period, timeZone) =>
        Effect.gen(function* () {
          const intervalStarts = intervalStartsOf(
            period,
            DateTime.setZone(yield* DateTime.now, timeZone),
          )
          const periodStart = intervalStarts[0] as DateTime.Zoned
          const runs = yield* runsStartedSince(DateTime.toUtc(periodStart))
          const nameOf = yield* projectNames
          const attemptHistory = yield* store.attemptHistorySince(DateTime.toUtc(periodStart))
          return {
            total: spendingTotalOf(runs),
            failedAttempts: spendingTotalOf(runsOfAttempts(runs, failedAttemptsIn(attemptHistory))),
            mergedTasks: countMergedTasksIn(attemptHistory),
            intervals: spendingIntervalsOf(runs, intervalStarts),
            byWork: spendingByWork(runs),
            byAgent: spendingBy(runs, (run) => run.agent).map(({ key, total }) => ({
              agent: key,
              total,
            })),
            byProject: spendingBy(runs, (run) => run.project).map(({ key, total }) => {
              const name = nameOf.get(key)
              return { project: key, ...(name === undefined ? {} : { name }), total }
            }),
            byRequirement: yield* spendingByRequirement(runs),
          }
        }).pipe(Effect.mapError(stateError)),

      ofProject: (project) =>
        runsOfProject(project).pipe(
          Effect.map((runs) => ({
            requirements: groupRunsBy(runs, (run) => requirementOfWork(run.work)).map(
              ({ key, runs: runsOfRequirement }) => ({
                requirement: key,
                total: spendingTotalOf(runsOfRequirement),
                byWork: spendingByWork(runsOfRequirement),
              }),
            ),
            tasks: groupRunsBy(runs, ({ work }) =>
              work._tag === "TaskAttempt" ? work.task : undefined,
            ).map(({ key, runs: runsOfTask }) => ({
              task: key,
              total: spendingTotalOf(runsOfTask),
              byAttempt: spendingByAttempt(runsOfTask),
            })),
          })),
          Effect.mapError(stateError),
        ),
    })
  }),
)
