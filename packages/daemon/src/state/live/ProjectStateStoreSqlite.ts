import {
  type Actor,
  ATTEMPT_CHANGES,
  type Change,
  ClaimedTaskStatus,
  ClaimLost,
  CycleDetected,
  type DaemonEvent,
  type DiscussionId,
  FinalRequirementStatus,
  FinalTaskStatus,
  type HistoryEntry,
  type HistoryPage,
  InvalidChange,
  keepReadyTasksWithNoConflict,
  MAX_REWORK_ROUNDS,
  type ProjectId,
  type Requirement,
  type RequirementId,
  RequirementNotFound,
  RequirementNumber,
  type RequirementStatus,
  type RequirementVersion,
  requirementNumberText,
  type Task,
  TaskAlreadyClaimed,
  type TaskId,
  TaskNotClaimable,
  TaskNotFound,
  TaskNumber,
  type TaskStatus,
  taskNumberText,
  UnsuccessfulTaskStatus,
} from "@agent-os/domain"
import { Context, DateTime, Duration, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlError, SqlSchema } from "effect/sql"
import { DeviceIdentity } from "../../device/index.ts"
import type { ChangeError } from "../ChangeError.ts"
import { DaemonEvents } from "../DaemonEvents.ts"
import { type StateError, stateError } from "../Errors.ts"
import { ProjectStateStore } from "../ProjectStateStore.ts"
import { DaemonEventsPubSub } from "./DaemonEventsPubSub.ts"
import {
  DiscussionFromRow,
  DiscussionRow,
  EdgeRow,
  EffortLimitColumn,
  HistoryFromRow,
  HistoryRow,
  HistoryWithPositionFromRow,
  LeaseColumn,
  ModelChoiceColumn,
  PullRequestTextColumn,
  RequirementFromRow,
  RequirementMessageFromRow,
  RequirementMessageRow,
  RequirementRow,
  SpecColumn,
  StructuredColumn,
  TASK_COLUMNS,
  TaskFromRow,
  TaskRow,
} from "./rows.ts"

const FINAL: ReadonlyArray<TaskStatus> = FinalTaskStatus.literals
const CLAIMED: ReadonlyArray<TaskStatus> = ClaimedTaskStatus.literals
const UNSUCCESSFUL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set(UnsuccessfulTaskStatus.literals)
const FINAL_REQUIREMENT: ReadonlyArray<RequirementStatus> = FinalRequirementStatus.literals

const ProjectAndId = Schema.Struct({ project: Schema.String, id: Schema.String })

/** The task, requirement or discussion a change is about: the `subject` of its history row. */
const subjectOf = (change: Change): TaskId | RequirementId | DiscussionId => {
  switch (change.type) {
    case "requirement.created":
    case "requirement.message":
    case "requirement.shaped":
    case "requirement.locked":
    case "requirement.replaced":
    case "requirement.cancelled":
    case "requirement.discarded":
    case "requirement.renamed":
    case "requirement.effortLimit.changed":
    case "requirement.modelChoice.changed":
    case "requirement.plan.approval.asked":
    case "requirement.plan.approved":
      return change.payload.requirement
    case "discussion.opened":
    case "discussion.resolved":
      return change.payload.discussion
    case "task.edge.added":
    case "task.edge.removed":
      return change.payload.from
    default:
      return change.payload.task
  }
}

/**
 * Deletes every Core state row of the project, history included: the only path that may delete
 * history rows (the `forgetting` gate). Not a ProjectStateStore call: `ProjectRegistry.forget` runs it in the
 * transaction that deletes the project row, so a project and its state go together.
 * Lint (`forget-via-project-registry`) allows no other caller.
 */
export const deleteProjectState = (project: ProjectId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`INSERT INTO forgetting (project_id) VALUES (${project})`
    yield* sql`DELETE FROM history WHERE project_id = ${project}`
    yield* sql`DELETE FROM edges WHERE project_id = ${project}`
    yield* sql`DELETE FROM discussions WHERE project_id = ${project}`
    yield* sql`UPDATE tasks SET parent = NULL WHERE project_id = ${project}`
    yield* sql`DELETE FROM tasks WHERE project_id = ${project}`
    yield* sql`DELETE FROM requirement_messages WHERE project_id = ${project}`
    yield* sql`DELETE FROM requirements WHERE project_id = ${project}`
    yield* sql`DELETE FROM forgetting WHERE project_id = ${project}`
  })

/**
 * The events of the transaction that runs now, which wait for its commit. Not set outside a
 * transaction.
 */
const EventsWaitingForCommit = Context.Reference<Array<DaemonEvent> | undefined>(
  "@agent-os/daemon/state/EventsWaitingForCommit",
  { defaultValue: () => undefined },
)

/**
 * `ProjectStateStore` on the state database (`StateDatabaseSqlite`, docs/state.md). The schemas of
 * `rows.ts` map rows to domain models both ways: `SqlSchema` decodes every query result and
 * encodes every insert with them. Each write is one transaction. Needs `SqlClient` and
 * `DeviceIdentity` (the holder of claims). Also gives the `DaemonEvents` it publishes to.
 */
const ProjectStateStoreOnly = Layer.effect(
  ProjectStateStore,
  Effect.gen(function* () {
    const device = yield* DeviceIdentity
    const sql = yield* SqlClient.SqlClient
    const daemonEvents = yield* DaemonEvents
    const run = <A>(effect: Effect.Effect<A, unknown>) => Effect.mapError(effect, stateError)

    /** A time in the `lease_until` encoding. */
    const millis = (time: DateTime.Utc) => run(Schema.encodeEffect(LeaseColumn)(time))
    /** Now plus `ttl`: the end of a lease. */
    const leaseEnd = (ttl: Duration.Input) =>
      Effect.map(DateTime.now, DateTime.addDuration(Duration.fromInputUnsafe(ttl)))

    const sqlTransaction = <A, E, R>(
      body: Effect.Effect<A, E, R>,
    ): Effect.Effect<A, E | StateError, R> =>
      sql
        .withTransaction(body)
        .pipe(Effect.mapError((e) => (SqlError.isSqlError(e) ? stateError(e) : (e as E))))

    /**
     * One transaction; nested calls join it (as savepoints). SQL failures become `StateError`.
     * Its events go to `DaemonEvents` after the outer transaction commits; a nested call that
     * rolls back drops its own events.
     */
    const inTransaction = <A, E, R>(
      body: Effect.Effect<A, E, R>,
    ): Effect.Effect<A, E | StateError, R> =>
      Effect.gen(function* () {
        const eventsOfOuterTransaction = yield* EventsWaitingForCommit
        const eventsOfThisTransaction: Array<DaemonEvent> = []
        const result = yield* sqlTransaction(body).pipe(
          Effect.provideService(EventsWaitingForCommit, eventsOfThisTransaction),
        )
        if (eventsOfOuterTransaction === undefined) {
          yield* Effect.forEach(eventsOfThisTransaction, daemonEvents.publish, { discard: true })
        } else {
          eventsOfOuterTransaction.push(...eventsOfThisTransaction)
        }
        return result
      })

    // Reads

    /** Tasks of the project, filtered by `where` (SQL on `t`), oldest ID first. */
    const taskRows = (project: ProjectId, where: string, params: ReadonlyArray<unknown>) =>
      SqlSchema.findAll({
        Request: Schema.String,
        Result: TaskFromRow,
        execute: (p) =>
          sql.unsafe(
            `SELECT ${TASK_COLUMNS} FROM tasks t WHERE t.project_id = ? ${where} ORDER BY t.id`,
            [p, ...params],
          ),
      })(project).pipe(run)

    const findTask = (project: ProjectId, id: string) =>
      Effect.map(taskRows(project, "AND t.id = ?", [id]), (rows) => rows[0])

    const findRequirement = SqlSchema.findOneOption({
      Request: ProjectAndId,
      Result: RequirementFromRow,
      execute: (r) =>
        sql`SELECT * FROM requirements WHERE project_id = ${r.project} AND id = ${r.id}`,
    })
    const requirementRow = (project: ProjectId, id: string) =>
      findRequirement({ project, id }).pipe(run, Effect.map(Option.getOrUndefined))

    const findDiscussion = SqlSchema.findOneOption({
      Request: ProjectAndId,
      Result: DiscussionFromRow,
      execute: (r) =>
        sql`SELECT * FROM discussions WHERE project_id = ${r.project} AND id = ${r.id}`,
    })
    const discussionRow = (project: ProjectId, id: string) =>
      findDiscussion({ project, id }).pipe(run, Effect.map(Option.getOrUndefined))

    const insertRequirement = SqlSchema.void({
      Request: RequirementRow,
      execute: (row) => sql`INSERT INTO requirements ${sql.insert(row)}`,
    })
    const insertTask = SqlSchema.void({
      Request: TaskRow,
      execute: (row) => sql`INSERT INTO tasks ${sql.insert(row)}`,
    })
    const insertDiscussion = SqlSchema.void({
      Request: DiscussionRow,
      execute: (row) => sql`INSERT INTO discussions ${sql.insert(row)}`,
    })
    const insertEdge = SqlSchema.void({
      Request: EdgeRow,
      execute: (row) => sql`INSERT OR IGNORE INTO edges ${sql.insert(row)}`,
    })
    const insertHistory = SqlSchema.void({
      Request: HistoryRow,
      execute: (row) => sql`INSERT INTO history ${sql.insert(row)}`,
    })
    const listRequirements = SqlSchema.findAll({
      Request: Schema.String,
      Result: RequirementFromRow,
      execute: (project) =>
        sql`SELECT * FROM requirements WHERE project_id = ${project} ORDER BY id`,
    })
    const insertMessage = SqlSchema.void({
      Request: RequirementMessageRow,
      execute: (row) => sql`INSERT INTO requirement_messages ${sql.insert(row)}`,
    })
    const listMessages = SqlSchema.findAll({
      Request: ProjectAndId,
      Result: RequirementMessageFromRow,
      execute: (r) => sql`SELECT * FROM requirement_messages
          WHERE project_id = ${r.project} AND requirement_id = ${r.id} ORDER BY seq`,
    })
    const listOpenDiscussions = SqlSchema.findAll({
      Request: Schema.String,
      Result: DiscussionFromRow,
      execute: (project) => sql`SELECT * FROM discussions
          WHERE project_id = ${project} AND status = 'open' ORDER BY id`,
    })
    const listProjectHistory = SqlSchema.findAll({
      Request: Schema.Struct({
        project: Schema.String,
        before: Schema.NullOr(Schema.Int),
        limit: Schema.Int,
      }),
      Result: HistoryWithPositionFromRow,
      execute: (r) => sql`SELECT * FROM history
          WHERE project_id = ${r.project} AND (${r.before} IS NULL OR seq < ${r.before})
          ORDER BY seq DESC LIMIT ${r.limit}`,
    })
    const listHistory = SqlSchema.findAll({
      Request: ProjectAndId,
      Result: HistoryFromRow,
      execute: (r) => sql`SELECT * FROM history
          WHERE project_id = ${r.project} AND subject = ${r.id} ORDER BY seq`,
    })
    const listAttemptHistorySince = SqlSchema.findAll({
      Request: Schema.DateTimeUtcFromString,
      Result: HistoryFromRow,
      execute: (since) => sql`SELECT * FROM history
          WHERE at >= ${since} AND json_extract(change, '$.type') IN ${sql.in(ATTEMPT_CHANGES)}
          ORDER BY seq`,
    })

    /**
     * Planned, unclaimed, every dependency done, no open discussion names it (invariant 8), and
     * its requirement does not wait for the user to approve the plan.
     */
    const READY = `AND t.status = 'planned' AND t.claimed_by IS NULL
      AND NOT EXISTS (SELECT 1 FROM requirements r
        WHERE r.project_id = t.project_id AND r.id = t.requirement_id
          AND r.status = 'waiting_for_approval')
      AND NOT EXISTS (SELECT 1 FROM edges e JOIN tasks d
        ON d.project_id = e.project_id AND d.id = e.to_task
        WHERE e.project_id = t.project_id AND e.from_task = t.id AND d.status <> 'done')
      AND NOT EXISTS (SELECT 1 FROM discussions q, json_each(q.blocks) b
        WHERE q.project_id = t.project_id AND q.status = 'open' AND b.value = t.id)`

    /** Holds a footprint (R4): from the claim until the PR merges or the task ends. */
    const IN_FLIGHT = `AND t.status IN ('claimed', 'running', 'verified', 'in_review')`

    /** R1 to R3 in SQL (`READY`), then R4 and R5 with `keepReadyTasksWithNoConflict` (docs/execution.md). */
    const readyTasks = (project: ProjectId) =>
      Effect.gen(function* () {
        const candidates = yield* taskRows(project, READY, [])
        if (candidates.length === 0) return candidates
        return keepReadyTasksWithNoConflict(candidates, yield* taskRows(project, IN_FLIGHT, []))
      })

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

    /**
     * After a requirement's state changes: `blocked` while a discussion is open, then `failed`
     * as soon as a task of its current version failed (owner, 2026-12-16), else derived.
     * `waiting_for_approval` stays until `requirement.plan.approved`, while a task is unfinished.
     */
    const refreshRequirement = (project: ProjectId, id: string) =>
      Effect.gen(function* () {
        const req = yield* requirementRow(project, id)
        if (req === undefined || FINAL_REQUIREMENT.includes(req.status)) return
        const [open] = yield* run(
          sql<{ n: number }>`SELECT count(*) AS n FROM discussions
            WHERE project_id = ${project} AND requirement_id = ${id} AND status = 'open'`,
        )
        const [tasks] = yield* run(
          sql<{ n: number; done: number; failed: number }>`SELECT count(*) AS n,
              coalesce(sum(status = 'done'), 0) AS done,
              coalesce(sum(status = 'failed'), 0) AS failed
            FROM tasks WHERE project_id = ${project} AND requirement_id = ${id}
              AND requirement_version = ${req.version} AND status <> 'discarded'`,
        )
        const status: RequirementStatus =
          (open?.n ?? 0) > 0
            ? "blocked"
            : (tasks?.failed ?? 0) > 0
              ? "failed"
              : (tasks?.n ?? 0) > 0
                ? tasks?.n === tasks?.done
                  ? "done"
                  : req.status === "waiting_for_approval"
                    ? "waiting_for_approval"
                    : "planned"
                : req.lockedAt !== undefined
                  ? "locked"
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
      /** The requirement, if it is a draft: only a draft takes chat messages and changes. */
      const draftRequirement = (id: string) =>
        Effect.gen(function* () {
          const req = yield* requirementRow(project, id)
          if (req === undefined) return yield* invalid(`requirement ${id} does not exist`)
          if (req.status !== "draft") return yield* invalid(`requirement ${id} is ${req.status}`)
          return req
        })
      /**
       * A requirement can be replaced or cancelled when it is not a draft and not final.
       * `ChangeManager` checks the stricter rule (C6) before.
       */
      const requirementThatCanBeReplaced = (id: string) =>
        Effect.gen(function* () {
          const req = yield* requirementRow(project, id)
          if (req === undefined) return yield* invalid(`requirement ${id} does not exist`)
          if (req.status === "draft" || FINAL_REQUIREMENT.includes(req.status)) {
            return yield* invalid(`requirement ${id} is ${req.status}`)
          }
          return req
        })
      /** Discard comes first: a requirement ends only with no unfinished task left. */
      const refuseUnfinishedTasksOf = (id: string) =>
        Effect.gen(function* () {
          const [unfinished] = yield* run(
            sql<{ n: number }>`SELECT count(*) AS n FROM tasks
              WHERE project_id = ${project} AND requirement_id = ${id}
                AND status NOT IN ('done', 'failed', 'discarded')`,
          )
          if ((unfinished?.n ?? 0) > 0) {
            return yield* invalid(`requirement ${id} has ${unfinished?.n} unfinished tasks`)
          }
        })
      /** One more than the highest number that `table` holds for the project. */
      const nextNumber = (table: "requirements" | "tasks") =>
        Effect.map(
          run(
            sql<{ next: number }>`SELECT coalesce(max(number), 0) + 1 AS next
              FROM ${sql(table)} WHERE project_id = ${project}`,
          ),
          ([row]) => row?.next ?? 1,
        )
      const failedTaskOfOpenRequirement = (id: string) =>
        Effect.gen(function* () {
          const task = yield* findTask(project, id)
          if (task === undefined) return yield* invalid(`task ${id} does not exist`)
          if (task.status !== "failed") {
            return yield* invalid(`${taskNumberText(task)} did not fail: it is ${task.status}`)
          }
          const requirement = yield* requirementRow(project, task.requirementId)
          if (requirement !== undefined && FINAL_REQUIREMENT.includes(requirement.status)) {
            return yield* invalid(
              `${requirementNumberText(requirement)} was ${requirement.status}, so its tasks do not start again`,
            )
          }
          return task
        })
      /** One task provides a contract (V1): the plan of a change may have given it to a new task. */
      const refuseWhenAnotherTaskProvidesItsContracts = (task: Task) =>
        Effect.gen(function* () {
          const otherProvider = (yield* taskRows(project, "", [])).find(
            (other) =>
              other.id !== task.id &&
              !UNSUCCESSFUL_TASK_STATUSES.has(other.status) &&
              other.spec.provides.some((contract) => task.spec.provides.includes(contract)),
          )
          if (otherProvider === undefined) return
          return yield* invalid(
            `${taskNumberText(otherProvider)} does the work of ${taskNumberText(task)} now`,
          )
        })
      const endTask = (id: string, status: TaskStatus, note: string | null) =>
        run(sql`UPDATE tasks SET status = ${status}, note = ${note},
              claimed_by = NULL, lease_until = NULL
            WHERE project_id = ${project} AND id = ${id}`)

      return Effect.gen(function* () {
        switch (change.type) {
          case "requirement.created": {
            const { requirement, text, replaces, effortLimit, modelChoice } = change.payload
            if ((yield* requirementRow(project, requirement)) !== undefined) {
              return yield* invalid(`requirement ${requirement} exists`)
            }
            if (replaces !== undefined) yield* requirementThatCanBeReplaced(replaces)
            yield* run(
              insertRequirement({
                projectId: project,
                id: requirement,
                number: RequirementNumber.make(yield* nextNumber("requirements")),
                version: 1 as RequirementVersion,
                text,
                status: "draft",
                ...(replaces === undefined ? {} : { replaces }),
                ...(effortLimit === undefined ? {} : { effortLimit }),
                ...(modelChoice === undefined ? {} : { modelChoice }),
              }),
            )
            return
          }
          case "requirement.message": {
            const { requirement, role, text } = change.payload
            yield* draftRequirement(requirement)
            const [last] = yield* run(
              sql<{ seq: number | null }>`SELECT max(seq) AS seq FROM requirement_messages
                WHERE project_id = ${project} AND requirement_id = ${requirement}`,
            )
            yield* run(
              insertMessage({
                projectId: project,
                requirementId: requirement,
                seq: (last?.seq ?? 0) + 1,
                role,
                text,
                at: yield* DateTime.now,
              }),
            )
            return
          }
          case "requirement.shaped": {
            const { requirement, structured } = change.payload
            yield* draftRequirement(requirement)
            const json = yield* run(Schema.encodeEffect(StructuredColumn)(structured))
            yield* run(sql`UPDATE requirements SET structured = ${json}
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.locked": {
            const { requirement } = change.payload
            const req = yield* draftRequirement(requirement)
            if (req.structured === undefined) {
              return yield* invalid(`requirement ${requirement} has no structured form`)
            }
            const at = yield* run(
              Schema.encodeEffect(Schema.DateTimeUtcFromString)(yield* DateTime.now),
            )
            yield* run(sql`UPDATE requirements SET locked_at = ${at}
              WHERE project_id = ${project} AND id = ${requirement}`)
            yield* refreshRequirement(project, requirement)
            return
          }
          case "requirement.replaced": {
            const { requirement, by } = change.payload
            yield* requirementThatCanBeReplaced(requirement)
            yield* refuseUnfinishedTasksOf(requirement)
            const replacement = yield* requirementRow(project, by)
            if (replacement?.replaces !== requirement || replacement.lockedAt === undefined) {
              return yield* invalid(
                `requirement ${by} is not a locked replacement of ${requirement}`,
              )
            }
            yield* run(sql`UPDATE requirements SET status = 'replaced', replaced_by = ${by}
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.cancelled": {
            const { requirement } = change.payload
            yield* requirementThatCanBeReplaced(requirement)
            yield* refuseUnfinishedTasksOf(requirement)
            yield* run(sql`UPDATE requirements SET status = 'cancelled'
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.discarded": {
            const { requirement } = change.payload
            yield* draftRequirement(requirement)
            yield* run(sql`UPDATE requirements SET status = 'discarded'
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.renamed": {
            const { requirement, name } = change.payload
            if ((yield* requirementRow(project, requirement)) === undefined) {
              return yield* invalid(`requirement ${requirement} does not exist`)
            }
            yield* run(sql`UPDATE requirements SET name = ${name}
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.effortLimit.changed": {
            const { requirement, effortLimit } = change.payload
            if ((yield* requirementRow(project, requirement)) === undefined) {
              return yield* invalid(`requirement ${requirement} does not exist`)
            }
            const json =
              effortLimit === undefined
                ? null
                : yield* run(Schema.encodeEffect(EffortLimitColumn)(effortLimit))
            yield* run(sql`UPDATE requirements SET effort_limit = ${json}
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.modelChoice.changed": {
            const { requirement, modelChoice } = change.payload
            if ((yield* requirementRow(project, requirement)) === undefined) {
              return yield* invalid(`requirement ${requirement} does not exist`)
            }
            const json =
              modelChoice === undefined
                ? null
                : yield* run(Schema.encodeEffect(ModelChoiceColumn)(modelChoice))
            yield* run(sql`UPDATE requirements SET model_choice = ${json}
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.plan.approval.asked": {
            const { requirement } = change.payload
            const req = yield* requirementRow(project, requirement)
            if (req?.status !== "planned") {
              return yield* invalid(`requirement ${requirement} is ${req?.status ?? "missing"}`)
            }
            const [started] = yield* run(
              sql<{ n: number }>`SELECT count(*) AS n FROM tasks
                WHERE project_id = ${project} AND requirement_id = ${requirement}
                  AND (status <> 'planned' OR attempts > 0)`,
            )
            if ((started?.n ?? 0) > 0) {
              return yield* invalid(`requirement ${requirement} has tasks that started`)
            }
            yield* run(sql`UPDATE requirements SET status = 'waiting_for_approval'
              WHERE project_id = ${project} AND id = ${requirement}`)
            return
          }
          case "requirement.plan.approved": {
            const { requirement } = change.payload
            const req = yield* requirementRow(project, requirement)
            if (req?.status !== "waiting_for_approval") {
              return yield* invalid(`requirement ${requirement} is ${req?.status ?? "missing"}`)
            }
            yield* run(sql`UPDATE requirements SET status = 'planned'
              WHERE project_id = ${project} AND id = ${requirement}`)
            yield* refreshRequirement(project, requirement)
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
                projectId: project,
                id: discussion,
                requirementId: requirement,
                question,
                blocks,
                status: "open",
              }),
            )
            yield* refreshRequirement(project, requirement)
            return
          }
          case "discussion.resolved": {
            const { discussion, answer } = change.payload
            const row = yield* discussionRow(project, discussion)
            if (row === undefined) return yield* invalid(`discussion ${discussion} does not exist`)
            if (row.status !== "open") return yield* invalid(`discussion ${discussion} is resolved`)
            yield* run(sql`UPDATE discussions SET status = 'resolved', answer = ${answer}
              WHERE project_id = ${project} AND id = ${discussion}`)
            yield* refreshRequirement(project, row.requirementId)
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
            if (req.status !== "locked" && req.status !== "planned") {
              return yield* invalid(`requirement ${requirement} is ${req.status}, not locked`)
            }
            if ((yield* findTask(project, task)) !== undefined) {
              return yield* invalid(`task ${task} exists`)
            }
            if (parent !== undefined && (yield* findTask(project, parent)) === undefined) {
              return yield* invalid(`parent ${parent} does not exist`)
            }
            yield* run(
              insertTask({
                projectId: project,
                id: task,
                number: TaskNumber.make(yield* nextNumber("tasks")),
                requirementId: requirement,
                requirementVersion: version,
                ...(parent === undefined ? {} : { parent }),
                spec,
                status: "planned",
                attempts: 0,
                attemptsBeforeLastRetry: 0,
                failedAttempts: 0,
                reworkRounds: 0,
                prNumber: null,
                prUrl: null,
                prClosedAt: null,
              }),
            )
            yield* refreshRequirement(project, requirement)
            return
          }
          case "task.edge.removed": {
            const { from, to } = change.payload
            yield* openTask(from)
            const provider = yield* findTask(project, to)
            if (provider === undefined || !UNSUCCESSFUL_TASK_STATUSES.has(provider.status)) {
              return yield* invalid(`task ${to} can still finish: ${from} still waits for it`)
            }
            yield* run(sql`DELETE FROM edges
              WHERE project_id = ${project} AND from_task = ${from} AND to_task = ${to}`)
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
            yield* run(insertEdge({ projectId: project, fromTask: from, toTask: to }))
            return
          }
          case "task.claimed": {
            const { task, holder, leaseUntil } = change.payload
            yield* openTask(task, ["planned"])
            const ready = yield* readyTasks(project)
            if (!ready.some((t) => t.id === task))
              return yield* invalid(`task ${task} is not ready`)
            yield* run(sql`UPDATE tasks SET status = 'claimed', claimed_by = ${holder},
                lease_until = ${yield* millis(leaseUntil)}, attempts = attempts + 1
              WHERE project_id = ${project} AND id = ${task}`)
            return
          }
          case "task.started": {
            const { task, attempt } = change.payload
            const t = yield* openTask(task, ["claimed"])
            if (attempt !== t.attempts) {
              return yield* invalid(`attempt ${attempt} is not the current one (${t.attempts})`)
            }
            yield* run(sql`UPDATE tasks SET status = 'running'
              WHERE project_id = ${project} AND id = ${task}`)
            return
          }
          case "task.footprint.grown": {
            const { task, paths } = change.payload
            const t = yield* openTask(task, ["running"])
            const writes = [...new Set([...t.spec.writes, ...paths])]
            const json = yield* run(Schema.encodeEffect(SpecColumn)({ ...t.spec, writes }))
            yield* run(sql`UPDATE tasks SET spec = ${json}
              WHERE project_id = ${project} AND id = ${task}`)
            return
          }
          case "task.attempt.failed": {
            const { task, note } = change.payload
            yield* openTask(task, CLAIMED)
            yield* run(sql`UPDATE tasks SET status = 'planned', claimed_by = NULL,
                lease_until = NULL, note = ${note}, failed_attempts = failed_attempts + 1
              WHERE project_id = ${project} AND id = ${task}`)
            return
          }
          case "task.released": {
            const { task, note } = change.payload
            yield* openTask(task, CLAIMED)
            yield* run(sql`UPDATE tasks SET status = 'planned', claimed_by = NULL,
                lease_until = NULL, note = ${note ?? null}
              WHERE project_id = ${project} AND id = ${task}`)
            return
          }
          case "task.verified": {
            const { task, pullRequest } = change.payload
            yield* openTask(task, CLAIMED)
            yield* endTask(task, "verified", null)
            const json = yield* run(Schema.encodeEffect(PullRequestTextColumn)(pullRequest))
            yield* run(sql`UPDATE tasks SET pull_request_text = ${json}
              WHERE project_id = ${project} AND id = ${task}`)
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
            const t = yield* openTask(task, result.kind === "merged" ? ["in_review"] : CLAIMED)
            yield* endTask(task, "done", result.kind === "merged" ? null : result.note)
            yield* refreshRequirement(project, t.requirementId)
            return
          }
          case "task.failed": {
            const { task, note } = change.payload
            const t = yield* openTask(task)
            yield* endTask(task, "failed", note)
            yield* refreshRequirement(project, t.requirementId)
            return
          }
          case "task.retried": {
            const t = yield* failedTaskOfOpenRequirement(change.payload.task)
            yield* refuseWhenAnotherTaskProvidesItsContracts(t)
            yield* run(sql`UPDATE tasks SET status = 'planned', note = NULL, rework_rounds = 0,
                attempts_before_last_retry = attempts, failed_attempts = 0
              WHERE project_id = ${project} AND id = ${t.id}`)
            yield* refreshRequirement(project, t.requirementId)
            return
          }
          case "task.rework.needed": {
            const { task, reason, details } = change.payload
            const t = yield* openTask(task, ["in_review"])
            if (t.reworkRounds >= MAX_REWORK_ROUNDS) {
              return yield* invalid(`task ${task} went back to the agent ${t.reworkRounds} times`)
            }
            yield* run(sql`UPDATE tasks SET status = 'planned', note = ${`${reason}: ${details}`},
                rework_rounds = rework_rounds + 1
              WHERE project_id = ${project} AND id = ${task}`)
            return
          }
          case "task.discarded": {
            const { task } = change.payload
            const t = yield* openTask(task)
            yield* endTask(task, "discarded", null)
            yield* refreshRequirement(project, t.requirementId)
            return
          }
          case "pr.closed": {
            const { task } = change.payload
            const t = yield* findTask(project, task)
            if (t?.status !== "discarded" || t.pr === undefined || t.pr.closedAt !== undefined) {
              return yield* invalid(`task ${task} is not discarded with an open PR`)
            }
            const at = yield* run(
              Schema.encodeEffect(Schema.DateTimeUtcFromString)(yield* DateTime.now),
            )
            yield* run(sql`UPDATE tasks SET pr_closed_at = ${at}
              WHERE project_id = ${project} AND id = ${task}`)
            return
          }
        }
      })
    }

    const applyChange = (
      project: ProjectId,
      change: Change,
      actor: Actor,
    ): Effect.Effect<void, ChangeError> =>
      Effect.gen(function* () {
        yield* write(project, change)
        const entry: HistoryEntry = {
          subject: subjectOf(change),
          at: yield* DateTime.now,
          actor,
          change,
        }
        yield* run(insertHistory({ projectId: project, ...entry }))
        const eventsWaitingForCommit = yield* EventsWaitingForCommit
        eventsWaitingForCommit?.push({ _tag: "ProjectChangeApplied", project, entry })
      }).pipe(inTransaction)

    const daemon: Actor = { kind: "daemon", id: device.deviceId }

    /** Applies `task.released` with `note` to each task that `selectTasks` gives; returns them. */
    const releaseTasks = (
      project: ProjectId,
      selectTasks: Effect.Effect<ReadonlyArray<{ readonly id: TaskId }>, unknown>,
      note: string,
    ) =>
      Effect.gen(function* () {
        const tasks = yield* run(selectTasks)
        for (const { id } of tasks) {
          yield* applyChange(
            project,
            { type: "task.released", payload: { task: id, note } },
            daemon,
          )
        }
        return tasks.map((task) => task.id)
      })

    return ProjectStateStore.of({
      applyChange,

      transaction: inTransaction,

      claim: (project, task, ttl) =>
        Effect.gen(function* () {
          const t = yield* findTask(project, task)
          if (t === undefined) return yield* new TaskNotFound({ task })
          const now = yield* DateTime.now
          if (
            CLAIMED.includes(t.status) &&
            t.claimedBy !== undefined &&
            t.leaseUntil !== undefined &&
            DateTime.isGreaterThan(t.leaseUntil, now)
          ) {
            return yield* new TaskAlreadyClaimed({ task, holder: t.claimedBy })
          }
          if (t.status !== "planned") {
            return yield* new TaskNotClaimable({ task, status: t.status })
          }
          const leaseUntil = yield* leaseEnd(ttl)
          yield* applyChange(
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

      extendClaim: (project, task, ttl) =>
        Effect.gen(function* () {
          const until = yield* millis(yield* leaseEnd(ttl))
          const moved = yield* run(sql`UPDATE tasks SET lease_until = ${until}
            WHERE project_id = ${project} AND id = ${task}
              AND claimed_by = ${device.deviceId} AND ${sql.in("status", CLAIMED)}
            RETURNING id`)
          if (moved.length === 0) return yield* new ClaimLost({ task })
        }),

      releaseTasksWithExpiredClaims: (project) =>
        Effect.gen(function* () {
          const now = yield* millis(yield* DateTime.now)
          return yield* releaseTasks(
            project,
            sql<{ id: TaskId }>`SELECT id FROM tasks WHERE project_id = ${project}
              AND ${sql.in("status", CLAIMED)} AND lease_until < ${now} ORDER BY id`,
            "lease expired",
          )
        }),

      releaseTasksOfStoppedDaemon: (project) =>
        releaseTasks(
          project,
          sql<{ id: TaskId }>`SELECT id FROM tasks WHERE project_id = ${project}
            AND ${sql.in("status", CLAIMED)} ORDER BY id`,
          "the daemon stopped",
        ),

      requirement: (project, id) =>
        requirementRow(project, id).pipe(
          Effect.filterOrFail(
            (row): row is Requirement => row !== undefined,
            () => new RequirementNotFound({ requirement: id }),
          ),
        ),

      requirements: (project) => run(listRequirements(project)),

      task: (project, id) =>
        findTask(project, id).pipe(
          Effect.filterOrFail(
            (t): t is Task => t !== undefined,
            () => new TaskNotFound({ task: id }),
          ),
        ),

      tasks: (project) => taskRows(project, "", []),

      readyTasks,

      messages: (project, requirement) => run(listMessages({ project, id: requirement })),

      openDiscussions: (project) => run(listOpenDiscussions(project)),

      history: (project, subject) => run(listHistory({ project, id: subject })),

      projectHistory: (project, { before, limit }) =>
        Effect.map(
          run(listProjectHistory({ project, before: before ?? null, limit })),
          (rows): HistoryPage => {
            const entries = rows.map(({ seq: _position, ...entry }) => entry)
            const lastRow = rows.at(-1)
            return rows.length === limit && lastRow !== undefined
              ? { entries, nextPageBefore: lastRow.seq }
              : { entries }
          },
        ),

      attemptHistorySince: (since) => run(listAttemptHistorySince(since)),
    })
  }),
)

export const ProjectStateStoreSqlite = ProjectStateStoreOnly.pipe(
  Layer.provideMerge(DaemonEventsPubSub),
)
