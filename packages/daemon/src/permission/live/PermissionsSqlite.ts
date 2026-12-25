import {
  AutonomyLevel,
  DEFAULT_AUTONOMY_LEVEL,
  decideToolCall,
  type PermissionAnswer,
  type PermissionRequest,
  PermissionRequestId,
  PermissionRequestNotWaiting,
  PermissionRule,
  PermissionRuleId,
  PermissionRuleNotFound,
  PermissionRuleScope,
  type ProjectId,
  ProjectNotFound,
  type RequestedToolCall,
  type TaskId,
} from "@agent-os/domain"
import { DateTime, Deferred, Effect, Layer, Ref, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import type { ToolCallAnswer, ToolCallAnswerer } from "../../agent/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { json, row } from "../../sql/index.ts"
import { DaemonEvents, stateError } from "../../state/index.ts"
import { Permissions } from "../Permissions.ts"

/** The `permission_rules` table: one row per rule the user gave. */
export const PermissionRuleRow = row({
  ...PermissionRule.fields,
  scope: json(PermissionRuleScope),
})

/** The `project_autonomy` table: the level of each project whose user picked one. */
export const ProjectAutonomyRow = row({
  project: Schema.String,
  autonomy: AutonomyLevel,
})

/** A request that waits, and the agent's side of it: the answer it waits for. */
interface WaitingRequest {
  readonly request: PermissionRequest
  readonly answer: Deferred.Deferred<ToolCallAnswer>
}

/** The rule an answer saves, if it saves one: the exact tool kind and subject of the request. */
const ruleOfAnswer = (
  request: PermissionRequest,
  answer: PermissionAnswer,
): Pick<PermissionRule, "verdict" | "scope"> | undefined => {
  switch (answer) {
    case "AllowOnce":
    case "DenyOnce":
      return undefined
    case "AllowForTask":
      return { verdict: "allow", scope: { _tag: "OneTask", task: request.task } }
    case "AllowAlways":
      return { verdict: "allow", scope: { _tag: "WholeProject" } }
    case "DenyAlways":
      return { verdict: "deny", scope: { _tag: "WholeProject" } }
  }
}

const DENIED: ToolCallAnswer = { _tag: "Denied" }

const answerToAgent = (answer: PermissionAnswer): ToolCallAnswer => {
  switch (answer) {
    case "AllowOnce":
    case "AllowForTask":
    case "AllowAlways":
      return { _tag: "Allowed" }
    case "DenyOnce":
    case "DenyAlways":
      return DENIED
  }
}

/**
 * `Permissions` on the `permission_rules` and `project_autonomy` tables of the state database,
 * with the waiting requests in memory.
 * - A tool call that `decideToolCall` sends to the user becomes a waiting request; the agent's
 *   call waits on it until `answer`, or until the attempt's scope closes (then `Denied`).
 * - A failure to read the rules or the level answers `Denied` and logs a warning: an agent never
 *   gets a call that Agent OS could not check.
 * - A saved rule's pattern is the request's subject as it is; a `*` in it matches any text. The
 *   same rule is saved once (a unique key on the table).
 * Needs `SqlClient` (`StateDatabaseSqlite`), `ProjectRegistry`, `DaemonEvents` and `IdGenerator`.
 */
export const PermissionsSqlite = Layer.effect(
  Permissions,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const registry = yield* ProjectRegistry
    const daemonEvents = yield* DaemonEvents
    const ids = yield* IdGenerator
    const waitingRequests = yield* Ref.make<ReadonlyArray<WaitingRequest>>([])

    const rulesOfProjectQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: PermissionRuleRow,
      execute: (project) =>
        sql`SELECT * FROM permission_rules WHERE project = ${project} ORDER BY given_at, id`,
    })
    const insertRule = SqlSchema.void({
      Request: PermissionRuleRow,
      execute: (rule) =>
        sql`INSERT INTO permission_rules ${sql.insert(rule)} ON CONFLICT DO NOTHING`,
    })
    const autonomyQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: ProjectAutonomyRow,
      execute: (project) => sql`SELECT * FROM project_autonomy WHERE project = ${project}`,
    })
    const upsertAutonomy = SqlSchema.void({
      Request: ProjectAutonomyRow,
      execute: (r) =>
        sql`INSERT INTO project_autonomy ${sql.insert(r)}
            ON CONFLICT (project) DO UPDATE SET autonomy = excluded.autonomy`,
    })

    const rulesOfProject = (project: ProjectId) =>
      rulesOfProjectQuery(project).pipe(Effect.mapError(stateError))

    const savedAutonomyOf = (project: ProjectId) =>
      autonomyQuery(project).pipe(
        Effect.map((found) =>
          found._tag === "Some" ? found.value.autonomy : DEFAULT_AUTONOMY_LEVEL,
        ),
        Effect.mapError(stateError),
      )

    const ensureProjectExists = (project: ProjectId) =>
      Effect.gen(function* () {
        const projects = yield* registry.list
        if (!projects.some((listed) => listed.record.id === project)) {
          return yield* new ProjectNotFound({ project })
        }
      })

    const announceRequestsChanged = (project: ProjectId) =>
      daemonEvents.publish({ _tag: "PermissionRequestsChanged", project })

    const announceSettingsChanged = (project: ProjectId) =>
      daemonEvents.publish({ _tag: "PermissionSettingsChanged", project })

    /** Takes the matching requests out of the waiting list, and gives them. */
    const takeWaitingRequests = (predicate: (waiting: WaitingRequest) => boolean) =>
      Ref.modify(waitingRequests, (all) => [
        all.filter(predicate),
        all.filter((waiting) => !predicate(waiting)),
      ])

    const waitForTheUser = (
      attempt: { readonly project: ProjectId; readonly task: TaskId; readonly attempt: number },
      toolCall: RequestedToolCall,
    ) =>
      Effect.gen(function* () {
        const request: PermissionRequest = {
          id: PermissionRequestId.make(yield* ids.make("permissionRequest")),
          project: attempt.project,
          task: attempt.task,
          attempt: attempt.attempt,
          toolCall,
          askedAt: yield* DateTime.now,
        }
        const answer = yield* Deferred.make<ToolCallAnswer>()
        yield* Ref.update(waitingRequests, (all) => [...all, { request, answer }])
        yield* announceRequestsChanged(attempt.project)
        return yield* Deferred.await(answer).pipe(
          Effect.ensuring(
            takeWaitingRequests((waiting) => waiting.request.id === request.id).pipe(
              Effect.flatMap((taken) =>
                taken.length > 0 ? announceRequestsChanged(attempt.project) : Effect.void,
              ),
            ),
          ),
        )
      })

    const answererForAttempt: Permissions["Service"]["answererForAttempt"] = (attempt) =>
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          takeWaitingRequests(
            (waiting) =>
              waiting.request.task === attempt.task && waiting.request.attempt === attempt.attempt,
          ).pipe(
            Effect.flatMap((ended) =>
              ended.length === 0
                ? Effect.void
                : Effect.forEach(ended, (waiting) => Deferred.succeed(waiting.answer, DENIED)).pipe(
                    Effect.andThen(announceRequestsChanged(attempt.project)),
                  ),
            ),
          ),
        )
        const answerer: ToolCallAnswerer = (toolCall) =>
          Effect.gen(function* () {
            const verdict = decideToolCall({
              access: "workspace-write",
              autonomy: yield* savedAutonomyOf(attempt.project),
              rules: yield* rulesOfProject(attempt.project),
              task: attempt.task,
              toolCall,
            })
            if (verdict._tag !== "AskTheUser") return verdict
            return yield* waitForTheUser(attempt, toolCall)
          }).pipe(
            Effect.catch((error) =>
              Effect.logWarning(
                `tool call denied: the rules could not be read (${error.message})`,
              ).pipe(Effect.as(DENIED)),
            ),
          )
        return answerer
      })

    const overview: Permissions["Service"]["overview"] = (project) =>
      Effect.gen(function* () {
        yield* ensureProjectExists(project)
        const waiting = yield* Ref.get(waitingRequests)
        return {
          project,
          autonomy: yield* savedAutonomyOf(project),
          waitingRequests: waiting
            .map((entry) => entry.request)
            .filter((request) => request.project === project),
          rules: yield* rulesOfProject(project),
        }
      })

    const saveRuleOfAnswer = (request: PermissionRequest, answer: PermissionAnswer) =>
      Effect.gen(function* () {
        const rule = ruleOfAnswer(request, answer)
        if (rule === undefined) return
        yield* insertRule({
          id: PermissionRuleId.make(yield* ids.make("permissionRule")),
          project: request.project,
          verdict: rule.verdict,
          toolKind: request.toolCall.toolKind,
          subjectPattern: request.toolCall.subject,
          scope: rule.scope,
          givenAt: yield* DateTime.now,
        }).pipe(Effect.mapError(stateError))
        yield* announceSettingsChanged(request.project)
      })

    const answer: Permissions["Service"]["answer"] = (requestId, answerOfUser) =>
      Effect.gen(function* () {
        const [waiting] = yield* takeWaitingRequests((entry) => entry.request.id === requestId)
        if (waiting === undefined) {
          return yield* new PermissionRequestNotWaiting({ request: requestId })
        }
        yield* announceRequestsChanged(waiting.request.project)
        yield* saveRuleOfAnswer(waiting.request, answerOfUser).pipe(
          Effect.ensuring(Deferred.succeed(waiting.answer, answerToAgent(answerOfUser))),
        )
      })

    const revoke: Permissions["Service"]["revoke"] = (rule) =>
      Effect.gen(function* () {
        const [deleted] = yield* sql<{
          project: ProjectId
        }>`DELETE FROM permission_rules WHERE id = ${rule} RETURNING project`.pipe(
          Effect.mapError(stateError),
        )
        if (deleted === undefined) return yield* new PermissionRuleNotFound({ rule })
        yield* announceSettingsChanged(deleted.project)
      })

    const autonomyOf: Permissions["Service"]["autonomyOf"] = (project) =>
      ensureProjectExists(project).pipe(Effect.andThen(savedAutonomyOf(project)))

    const setAutonomy: Permissions["Service"]["setAutonomy"] = (project, autonomy) =>
      ensureProjectExists(project).pipe(
        Effect.andThen(upsertAutonomy({ project, autonomy }).pipe(Effect.mapError(stateError))),
        Effect.andThen(announceSettingsChanged(project)),
      )

    return Permissions.of({ answererForAttempt, overview, answer, revoke, autonomyOf, setAutonomy })
  }),
)
