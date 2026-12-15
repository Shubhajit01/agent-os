import {
  type Actor,
  type Change,
  CycleDetected,
  type Discussion,
  type DiscussionId,
  type HistoryEntry,
  InvalidChange,
  type ProjectId,
  type Requirement,
  type RequirementId,
  RequirementNotFound,
  type RequirementVersion,
  type Task,
  TaskAlreadyClaimed,
  TaskId,
  TaskNotClaimable,
  TaskNotFound,
  type TaskStatus,
} from "@agent-os/domain"
import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-bun"
import { DateTime, Duration, Effect, Layer, Option, Path, Schema } from "effect"
import { Reactivity } from "effect/reactivity"
import { SqlClient, SqlSchema } from "effect/sql"
import { DeviceGuard, DeviceIdentity, Home } from "../../device/index.ts"
import type { ChangeError } from "../ChangeError.ts"
import { StateError } from "../Errors.ts"
import { Store } from "../Store.ts"
import { MIGRATIONS } from "./migrations.ts"
import { DiscussionRow, HistoryRow, RequirementRow, TaskRow } from "./rows.ts"

/** The Core state file, for all projects. */
export const STATE_FILE = "agent-os.sqlite"

const FINAL: ReadonlyArray<TaskStatus> = ["done", "failed", "discarded"]
const ACTIVE: ReadonlyArray<TaskStatus> = ["claimed", "running"]

const stateError = (e: unknown) =>
  e instanceof StateError
    ? e
    : new StateError({
        reason:
          typeof e === "object" && e !== null && "message" in e && typeof e.message === "string"
            ? e.message
            : String(e),
      })

/** A `tasks` row with the IDs it waits for (from `edges`, as a JSON array). */
const TaskQuery = Schema.Struct({
  ...TaskRow.fields,
  depends_on: Schema.fromJsonString(Schema.Array(TaskId)),
})
type TaskQuery = typeof TaskQuery.Type

const ProjectAndId = Schema.Struct({ project: Schema.String, id: Schema.String })

const toTask = (r: TaskQuery): Task => ({
  id: r.id,
  requirementId: r.requirement_id,
  requirementVersion: r.requirement_version,
  ...(r.parent === null ? {} : { parent: r.parent }),
  dependsOn: r.depends_on,
  spec: r.spec,
  status: r.status,
  ...(r.claimed_by === null ? {} : { claimedBy: r.claimed_by }),
  ...(r.lease_until === null ? {} : { leaseUntil: r.lease_until }),
  attempts: r.attempts,
  ...(r.pr_number === null || r.pr_url === null
    ? {}
    : { pr: { number: r.pr_number, url: r.pr_url } }),
  ...(r.note === null ? {} : { note: r.note }),
})

const toRequirement = (r: RequirementRow): Requirement => ({
  id: r.id,
  version: r.version,
  text: r.text,
  status: r.status,
  ...(r.compiled === null ? {} : { compiled: r.compiled }),
})

const toDiscussion = (r: DiscussionRow): Discussion => ({
  id: r.id,
  requirementId: r.requirement_id,
  question: r.question,
  blocks: r.blocks,
  status: r.status,
  ...(r.answer === null ? {} : { answer: r.answer }),
})

const toHistoryEntry = (r: HistoryRow): HistoryEntry => ({
  subject: r.subject,
  at: r.at,
  actor: r.actor,
  change: r.change,
})

/** The task, requirement or discussion a change is about: the `subject` of its history row. */
const subjectOf = (change: Change): TaskId | RequirementId | DiscussionId => {
  switch (change.type) {
    case "requirement.created":
    case "requirement.revised":
      return change.payload.requirement
    case "requirement.compiled":
      return change.payload.compiled.requirementId
    case "discussion.opened":
    case "discussion.resolved":
      return change.payload.discussion
    case "task.edge.added":
      return change.payload.from
    default:
      return change.payload.task
  }
}

/**
 * `Store` on one SQLite file, `~/.agent-os/agent-os.sqlite` (docs/core-state.md), through
 * `@effect/sql-sqlite-bun`. Rows are the Effect Schemas of `rows.ts`; every query result is
 * decoded with `SqlSchema`. On start `SqliteMigrator` runs the migrations of `migrations.ts`;
 * before it migrates a file that has data, the Layer copies it with
 * `VACUUM INTO agent-os.sqlite.before-<version>`. Each write is one transaction.
 * `migrations` is for tests. Needs `Home`, `DeviceGuard` (the file must be in the home folder), `DeviceIdentity` (the
 * holder of claims) and `Path`.
 */
export const makeStoreSqlite = (migrations: typeof MIGRATIONS = MIGRATIONS) =>
  Layer.effect(
    Store,
    Effect.gen(function* () {
      const home = yield* Home
      const guard = yield* DeviceGuard
      const device = yield* DeviceIdentity
      const path = yield* Path.Path
      const file = path.join(home.root, STATE_FILE)
      yield* guard.allowWrite(file).pipe(Effect.mapError(stateError))
      const sql = yield* SqliteClient.make({ filename: file }).pipe(
        Effect.provide(Reactivity.layer),
        Effect.mapError(stateError),
      )
      const run = <A>(effect: Effect.Effect<A, unknown>) => Effect.mapError(effect, stateError)

      // Open: foreign keys, then the migrations (one transaction), after a copy of a used file.
      yield* run(sql`PRAGMA foreign_keys = ON`)
      const latest = Math.max(0, ...Object.keys(migrations).map((k) => Number.parseInt(k, 10)))
      const done = yield* sql<{ n: number | null }>`
        SELECT max(migration_id) AS n FROM effect_sql_migrations`.pipe(
        Effect.map((rows) => rows[0]?.n ?? 0),
        Effect.orElseSucceed(() => 0),
      )
      if (done > 0 && done < latest) {
        const copy = `${file}.before-${latest}`
        yield* guard.allowWrite(copy).pipe(Effect.mapError(stateError))
        yield* run(sql`VACUUM INTO ${copy}`)
      }
      yield* run(
        SqliteMigrator.run({ loader: SqliteMigrator.fromRecord(migrations) }).pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
        ),
      )

      const nowMs = Effect.map(DateTime.now, DateTime.toEpochMillis)

      /** One transaction; nested calls join it (as savepoints). SQL failures become `StateError`. */
      const inTransaction = <A, E, R>(
        body: Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E | StateError, R> =>
        sql
          .withTransaction(body)
          .pipe(Effect.mapError((e) => (isSqlError(e) ? stateError(e) : (e as E))))

      // Reads

      /** Tasks of the project, filtered by `where` (SQL on `t`), oldest ID first. */
      const taskRows = (project: ProjectId, where: string, params: ReadonlyArray<unknown>) =>
        SqlSchema.findAll({
          Request: Schema.String,
          Result: TaskQuery,
          execute: (p) =>
            sql.unsafe(
              `SELECT t.*, (SELECT json_group_array(e.to_task) FROM edges e
                 WHERE e.project_id = t.project_id AND e.from_task = t.id) AS depends_on
               FROM tasks t WHERE t.project_id = ? ${where} ORDER BY t.id`,
              [p, ...params],
            ),
        })(project).pipe(
          Effect.map((rows) => rows.map(toTask)),
          Effect.mapError(stateError),
        )

      const findTask = (project: ProjectId, id: string) =>
        Effect.map(taskRows(project, "AND t.id = ?", [id]), (rows) => rows[0])

      const findRequirement = SqlSchema.findOneOption({
        Request: ProjectAndId,
        Result: RequirementRow,
        execute: (r) =>
          sql`SELECT * FROM requirements WHERE project_id = ${r.project} AND id = ${r.id}`,
      })
      const requirementRow = (project: ProjectId, id: string) =>
        findRequirement({ project, id }).pipe(
          Effect.map(Option.getOrUndefined),
          Effect.mapError(stateError),
        )

      const findDiscussion = SqlSchema.findOneOption({
        Request: ProjectAndId,
        Result: DiscussionRow,
        execute: (r) =>
          sql`SELECT * FROM discussions WHERE project_id = ${r.project} AND id = ${r.id}`,
      })
      const discussionRow = (project: ProjectId, id: string) =>
        findDiscussion({ project, id }).pipe(
          Effect.map(Option.getOrUndefined),
          Effect.mapError(stateError),
        )

      const insertRequirement = SqlSchema.void({
        Request: RequirementRow.insert,
        execute: (row) => sql`INSERT INTO requirements ${sql.insert(row)}`,
      })
      const insertTask = SqlSchema.void({
        Request: TaskRow.insert,
        execute: (row) => sql`INSERT INTO tasks ${sql.insert(row)}`,
      })
      const insertDiscussion = SqlSchema.void({
        Request: DiscussionRow.insert,
        execute: (row) => sql`INSERT INTO discussions ${sql.insert(row)}`,
      })
      const insertHistory = SqlSchema.void({
        Request: HistoryRow.insert,
        execute: (row) => sql`INSERT INTO history ${sql.insert(row)}`,
      })
      const listRequirements = SqlSchema.findAll({
        Request: Schema.String,
        Result: RequirementRow,
        execute: (project) =>
          sql`SELECT * FROM requirements WHERE project_id = ${project} ORDER BY id`,
      })
      const listOpenDiscussions = SqlSchema.findAll({
        Request: Schema.String,
        Result: DiscussionRow,
        execute: (project) => sql`SELECT * FROM discussions
          WHERE project_id = ${project} AND status = 'open' ORDER BY id`,
      })
      const listHistory = SqlSchema.findAll({
        Request: ProjectAndId,
        Result: HistoryRow,
        execute: (r) => sql`SELECT * FROM history
          WHERE project_id = ${r.project} AND subject = ${r.id} ORDER BY seq`,
      })

      /** Planned, unclaimed, every dependency done, and no open discussion names it (invariant 8). */
      const READY = `AND t.status = 'planned' AND t.claimed_by IS NULL
      AND NOT EXISTS (SELECT 1 FROM edges e JOIN tasks d
        ON d.project_id = e.project_id AND d.id = e.to_task
        WHERE e.project_id = t.project_id AND e.from_task = t.id AND d.status <> 'done')
      AND NOT EXISTS (SELECT 1 FROM discussions q, json_each(q.blocks) b
        WHERE q.project_id = t.project_id AND q.status = 'open' AND b.value = t.id)`

      const readyTasks = (project: ProjectId) => taskRows(project, READY, [])

      // Writes

      /** `to` already waits for `from` (through edges): the path, else undefined. */
      const pathBetween = (project: ProjectId, start: string, goal: string) =>
        Effect.map(
          run(
            sql<{ path: string }>`
            WITH RECURSIVE walk(node, path) AS (
              SELECT ${start}, ${start}
              UNION
              SELECT e.to_task, walk.path || ',' || e.to_task
              FROM edges e JOIN walk ON e.from_task = walk.node
              WHERE e.project_id = ${project} AND length(walk.path) < 100000
            )
            SELECT path FROM walk WHERE node = ${goal} LIMIT 1`,
          ),
          (rows) => rows[0]?.path.split(","),
        )

      /** After a requirement's state changes: `blocked` while a discussion is open, else derived. */
      const refreshRequirement = (project: ProjectId, id: string) =>
        Effect.gen(function* () {
          const req = yield* requirementRow(project, id)
          if (req === undefined) return
          const [open] = yield* run(
            sql<{ n: number }>`SELECT count(*) AS n FROM discussions
            WHERE project_id = ${project} AND requirement_id = ${id} AND status = 'open'`,
          )
          const [tasks] = yield* run(
            sql<{ n: number; done: number }>`SELECT count(*) AS n,
              coalesce(sum(status = 'done'), 0) AS done
            FROM tasks WHERE project_id = ${project} AND requirement_id = ${id}
              AND requirement_version = ${req.version} AND status <> 'discarded'`,
          )
          const status =
            (open?.n ?? 0) > 0
              ? "blocked"
              : (tasks?.n ?? 0) > 0
                ? tasks?.n === tasks?.done
                  ? "done"
                  : "planned"
                : req.compiled !== null
                  ? "compiled"
                  : "draft"
          yield* run(
            sql`UPDATE requirements SET status = ${status} WHERE project_id = ${project} AND id = ${id}`,
          )
        })

      const write = (
        project: ProjectId,
        change: Change,
      ): Effect.Effect<void, InvalidChange | CycleDetected | StateError> => {
        const invalid = (reason: string) =>
          Effect.fail(new InvalidChange({ change: change.type, reason }))
        const openTask = (id: string, allowed?: ReadonlyArray<TaskStatus>) =>
          Effect.gen(function* () {
            const task = yield* findTask(project, id)
            if (task === undefined) return yield* invalid(`task ${id} does not exist`)
            if (FINAL.includes(task.status)) {
              return yield* invalid(`task ${id} is ${task.status}: it never changes again`)
            }
            if (allowed !== undefined && !allowed.includes(task.status)) {
              return yield* invalid(`task ${id} is ${task.status}`)
            }
            return task
          })
        const endTask = (id: string, status: TaskStatus, note: string | null) =>
          run(sql`UPDATE tasks SET status = ${status}, note = ${note},
              claimed_by = NULL, lease_until = NULL
            WHERE project_id = ${project} AND id = ${id}`)

        return Effect.gen(function* () {
          switch (change.type) {
            case "requirement.created": {
              const { requirement, text } = change.payload
              if ((yield* requirementRow(project, requirement)) !== undefined) {
                return yield* invalid(`requirement ${requirement} exists`)
              }
              yield* run(
                insertRequirement({
                  project_id: project,
                  id: requirement,
                  version: 1 as RequirementVersion,
                  text,
                  status: "draft",
                  compiled: null,
                }),
              )
              return
            }
            case "requirement.revised": {
              const { requirement, version, text } = change.payload
              const req = yield* requirementRow(project, requirement)
              if (req === undefined)
                return yield* invalid(`requirement ${requirement} does not exist`)
              if (version !== req.version + 1) {
                return yield* invalid(`version ${version} does not follow ${req.version}`)
              }
              yield* run(sql`UPDATE requirements SET version = ${version}, text = ${text},
                compiled = NULL, status = 'draft'
              WHERE project_id = ${project} AND id = ${requirement}`)
              return
            }
            case "requirement.compiled": {
              const { compiled } = change.payload
              const req = yield* requirementRow(project, compiled.requirementId)
              if (req === undefined) {
                return yield* invalid(`requirement ${compiled.requirementId} does not exist`)
              }
              if (compiled.version !== req.version) {
                return yield* invalid(`version ${compiled.version} is not current (${req.version})`)
              }
              yield* run(sql`UPDATE requirements SET compiled = ${JSON.stringify(compiled)}
              WHERE project_id = ${project} AND id = ${compiled.requirementId}`)
              yield* refreshRequirement(project, compiled.requirementId)
              return
            }
            case "discussion.opened": {
              const { discussion, requirement, question, blocks } = change.payload
              if ((yield* requirementRow(project, requirement)) === undefined) {
                return yield* invalid(`requirement ${requirement} does not exist`)
              }
              if ((yield* discussionRow(project, discussion)) !== undefined) {
                return yield* invalid(`discussion ${discussion} exists`)
              }
              for (const task of blocks) yield* openTask(task)
              yield* run(
                insertDiscussion({
                  project_id: project,
                  id: discussion,
                  requirement_id: requirement,
                  question,
                  blocks,
                  status: "open",
                  answer: null,
                }),
              )
              yield* refreshRequirement(project, requirement)
              return
            }
            case "discussion.resolved": {
              const { discussion, answer } = change.payload
              const row = yield* discussionRow(project, discussion)
              if (row === undefined)
                return yield* invalid(`discussion ${discussion} does not exist`)
              if (row.status !== "open")
                return yield* invalid(`discussion ${discussion} is resolved`)
              yield* run(sql`UPDATE discussions SET status = 'resolved', answer = ${answer}
              WHERE project_id = ${project} AND id = ${discussion}`)
              yield* refreshRequirement(project, row.requirement_id)
              return
            }
            case "task.planned": {
              const { task, requirement, version, parent, spec } = change.payload
              const req = yield* requirementRow(project, requirement)
              if (req === undefined)
                return yield* invalid(`requirement ${requirement} does not exist`)
              if (version !== req.version) {
                return yield* invalid(`version ${version} is not current (${req.version})`)
              }
              if ((yield* findTask(project, task)) !== undefined) {
                return yield* invalid(`task ${task} exists`)
              }
              if (parent !== undefined && (yield* findTask(project, parent)) === undefined) {
                return yield* invalid(`parent ${parent} does not exist`)
              }
              yield* run(
                insertTask({
                  project_id: project,
                  id: task,
                  requirement_id: requirement,
                  requirement_version: version,
                  parent: parent ?? null,
                  spec,
                  status: "planned",
                  claimed_by: null,
                  lease_until: null,
                  attempts: 0,
                  pr_number: null,
                  pr_url: null,
                  note: null,
                }),
              )
              yield* refreshRequirement(project, requirement)
              return
            }
            case "task.edge.added": {
              const { from, to } = change.payload
              if (from === to) return yield* new CycleDetected({ path: [from, to] })
              yield* openTask(from)
              if ((yield* findTask(project, to)) === undefined) {
                return yield* invalid(`task ${to} does not exist`)
              }
              const back = yield* pathBetween(project, to, from)
              if (back !== undefined) {
                return yield* new CycleDetected({ path: [from, ...back] as Array<TaskId> })
              }
              yield* run(sql`INSERT OR IGNORE INTO edges (project_id, from_task, to_task)
              VALUES (${project}, ${from}, ${to})`)
              return
            }
            case "task.claimed": {
              const { task, holder, leaseUntil } = change.payload
              yield* openTask(task, ["planned"])
              const ready = yield* taskRows(project, `AND t.id = ? ${READY}`, [task])
              if (ready.length === 0) return yield* invalid(`task ${task} is not ready`)
              yield* run(sql`UPDATE tasks SET status = 'claimed', claimed_by = ${holder},
                lease_until = ${DateTime.toEpochMillis(leaseUntil)}, attempts = attempts + 1
              WHERE project_id = ${project} AND id = ${task}`)
              return
            }
            case "task.released": {
              const { task, note } = change.payload
              yield* openTask(task, ACTIVE)
              yield* run(sql`UPDATE tasks SET status = 'planned', claimed_by = NULL,
                lease_until = NULL, note = ${note ?? null}
              WHERE project_id = ${project} AND id = ${task}`)
              return
            }
            case "task.verified": {
              const { task } = change.payload
              yield* openTask(task, ACTIVE)
              yield* endTask(task, "verified", null)
              return
            }
            case "pr.linked": {
              const { task, pr, url } = change.payload
              yield* openTask(task, ["verified"])
              yield* run(sql`UPDATE tasks SET status = 'in_review', pr_number = ${pr},
                pr_url = ${url}
              WHERE project_id = ${project} AND id = ${task}`)
              return
            }
            case "task.done": {
              const { task, result } = change.payload
              const t = yield* openTask(
                task,
                result.kind === "merged" ? ["in_review"] : ["claimed", "running"],
              )
              yield* endTask(task, "done", result.kind === "merged" ? null : result.note)
              yield* refreshRequirement(project, t.requirementId)
              return
            }
            case "task.failed": {
              const { task, note } = change.payload
              yield* openTask(task)
              yield* endTask(task, "failed", note)
              return
            }
            case "task.discarded": {
              const { task, version } = change.payload
              const t = yield* openTask(task)
              if (version <= t.requirementVersion) {
                return yield* invalid(
                  `version ${version} is not newer than the task's (${t.requirementVersion})`,
                )
              }
              yield* endTask(task, "discarded", null)
              yield* refreshRequirement(project, t.requirementId)
              return
            }
          }
        })
      }

      const apply = (
        project: ProjectId,
        change: Change,
        actor: Actor,
      ): Effect.Effect<void, ChangeError> =>
        Effect.gen(function* () {
          yield* write(project, change)
          yield* run(
            insertHistory({
              project_id: project,
              subject: subjectOf(change),
              at: yield* DateTime.now,
              actor,
              change,
            }),
          )
        }).pipe(inTransaction)

      const daemon: Actor = { kind: "daemon", id: device.deviceId }

      return Store.of({
        apply,

        transaction: (_project, body) => inTransaction(body),

        claim: (project, task, ttl) =>
          Effect.gen(function* () {
            const t = yield* findTask(project, task)
            if (t === undefined) return yield* new TaskNotFound({ task })
            const now = yield* nowMs
            if (
              ACTIVE.includes(t.status) &&
              t.claimedBy !== undefined &&
              t.leaseUntil !== undefined &&
              DateTime.toEpochMillis(t.leaseUntil) > now
            ) {
              return yield* new TaskAlreadyClaimed({ task, holder: t.claimedBy })
            }
            if (t.status !== "planned") {
              return yield* new TaskNotClaimable({ task, status: t.status })
            }
            const leaseUntil = DateTime.makeUnsafe(
              now + Duration.toMillis(Duration.fromInputUnsafe(ttl)),
            )
            yield* apply(
              project,
              { type: "task.claimed", payload: { task, holder: device.deviceId, leaseUntil } },
              daemon,
            ).pipe(
              Effect.catchTag("InvalidChange", () =>
                Effect.fail(new TaskNotClaimable({ task, status: t.status })),
              ),
            )
            const claimed = yield* findTask(project, task)
            if (claimed === undefined) return yield* new TaskNotFound({ task })
            return claimed
          }).pipe(inTransaction),

        heartbeat: (project, task, ttl) =>
          Effect.gen(function* () {
            const until = (yield* nowMs) + Duration.toMillis(Duration.fromInputUnsafe(ttl))
            yield* run(sql`UPDATE tasks SET lease_until = ${until}
            WHERE project_id = ${project} AND id = ${task}
              AND claimed_by = ${device.deviceId} AND status IN ('claimed', 'running')`)
          }),

        expireStale: (project) =>
          Effect.gen(function* () {
            const now = yield* nowMs
            const stale = yield* run(
              sql<{ id: TaskId }>`SELECT id FROM tasks WHERE project_id = ${project}
              AND status IN ('claimed', 'running') AND lease_until < ${now} ORDER BY id`,
            )
            for (const { id } of stale) {
              yield* apply(
                project,
                { type: "task.released", payload: { task: id, note: "lease expired" } },
                daemon,
              )
            }
            return stale.map((r) => r.id)
          }),

        forgetProject: (project) =>
          inTransaction(
            Effect.gen(function* () {
              yield* run(sql`INSERT INTO forgetting (project_id) VALUES (${project})`)
              yield* run(sql`DELETE FROM history WHERE project_id = ${project}`)
              yield* run(sql`DELETE FROM edges WHERE project_id = ${project}`)
              yield* run(sql`DELETE FROM discussions WHERE project_id = ${project}`)
              yield* run(sql`UPDATE tasks SET parent = NULL WHERE project_id = ${project}`)
              yield* run(sql`DELETE FROM tasks WHERE project_id = ${project}`)
              yield* run(sql`DELETE FROM requirements WHERE project_id = ${project}`)
              yield* run(sql`DELETE FROM forgetting WHERE project_id = ${project}`)
            }),
          ),

        requirement: (project, id) =>
          Effect.flatMap(
            requirementRow(project, id),
            (row): Effect.Effect<Requirement, RequirementNotFound> =>
              row === undefined
                ? Effect.fail(new RequirementNotFound({ requirement: id }))
                : Effect.succeed(toRequirement(row)),
          ),

        requirements: (project) =>
          listRequirements(project).pipe(
            Effect.map((rows) => rows.map(toRequirement)),
            Effect.mapError(stateError),
          ),

        task: (project, id) =>
          Effect.flatMap(
            findTask(project, id),
            (t): Effect.Effect<Task, TaskNotFound> =>
              t === undefined ? Effect.fail(new TaskNotFound({ task: id })) : Effect.succeed(t),
          ),

        tasks: (project) => taskRows(project, "", []),

        readyTasks,

        openDiscussions: (project) =>
          listOpenDiscussions(project).pipe(
            Effect.map((rows) => rows.map(toDiscussion)),
            Effect.mapError(stateError),
          ),

        history: (project, subject) =>
          listHistory({ project, id: subject }).pipe(
            Effect.map((rows) => rows.map(toHistoryEntry)),
            Effect.mapError(stateError),
          ),
      })
    }),
  )

/** `Store` on `~/.agent-os/agent-os.sqlite` with the shipped migrations. */
export const StoreSqlite = makeStoreSqlite()

const isSqlError = (e: unknown): boolean =>
  typeof e === "object" && e !== null && "_tag" in e && e._tag === "SqlError"
