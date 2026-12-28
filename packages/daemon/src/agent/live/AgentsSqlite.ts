import {
  AGENT_PRESETS,
  Agent,
  AgentId,
  AgentLaunch,
  AgentModelOffer,
  AgentModelSettings,
  type AgentName,
  DEFAULT_AGENT_MODEL_SETTINGS,
  PlanLimits,
  type SavedAgentFacts,
} from "@agent-os/domain"
import { DateTime, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { Home } from "../../device/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { json, nullable, row } from "../../sql/index.ts"
import { stateError } from "../../state/index.ts"
import { AgentRuntime } from "../AgentRuntime.ts"
import { Agents } from "../Agents.ts"
import { AgentAlreadyExists, AgentNotFound, AgentStartError } from "../Errors.ts"

/** The `agents` table: one row per agent on this device; `name` is unique, one row is default. */
export const AgentRow = row({
  ...Agent.fields,
  launch: json(AgentLaunch),
  protocolVersion: nullable(Schema.Int),
  adapterName: nullable(Schema.String),
  adapterVersion: nullable(Schema.String),
  isDefault: Schema.BooleanFromBit,
  modelSettings: json(AgentModelSettings),
})

const NO_MODEL_OFFER: AgentModelOffer = { models: [], efforts: [] }
const NO_PLAN_LIMITS: PlanLimits = []

/** The `saved_agent_facts` table: the last answer of each kind for each agent. */
export const SavedAgentFactRow = row({
  agentId: AgentId,
  kind: Schema.Literals(["model_offer", "plan_limits"]),
  value: Schema.String,
  savedAt: Schema.DateTimeUtcFromString,
})

/** The JSON of one answer in `saved_agent_facts.value`. */
const SavedModelOffer = json(AgentModelOffer)
const SavedPlanLimits = json(PlanLimits)

/** The adapter of a known agent name (own keys only: `constructor` is a valid name too). */
const presetLaunch = (name: AgentName): AgentLaunch | undefined =>
  Object.hasOwn(AGENT_PRESETS, name) ? AGENT_PRESETS[name]?.launch : undefined

/**
 * `Agents` on the `agents` table of the state database.
 * - `add`: name taken: `AgentAlreadyExists`. No launch and no preset: `AgentStartError`. Then
 *   `AgentRuntime.handshake`; only after it: one insert, default when it is the first agent.
 * - `remove`: one transaction; a removed default passes to the oldest agent left.
 * - `changeModelSettings`: one update of the `model_settings` JSON column.
 * - `modelOffer`, `planLimits`: a session in the Agent OS home folder, with no prompt. The answer
 *   is saved in `saved_agent_facts` for `savedFacts`; a save that fails does not fail the call.
 * Needs `SqlClient` (`StateDatabaseSqlite`), `AgentRuntime`, `IdGenerator` and `Home`.
 */
export const AgentsSqlite = Layer.effect(
  Agents,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const runtime = yield* AgentRuntime
    const ids = yield* IdGenerator
    const home = yield* Home
    // Destructured: `runtime.open(...)` reads like a FileSystem call to the lint rule.
    const { open: openAgentSession } = runtime

    const all = SqlSchema.findAll({
      Request: Schema.Void,
      Result: AgentRow,
      execute: () => sql`SELECT * FROM agents ORDER BY id`,
    })
    const byName = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: AgentRow,
      execute: (name) => sql`SELECT * FROM agents WHERE name = ${name}`,
    })
    const theDefault = SqlSchema.findOneOption({
      Request: Schema.Void,
      Result: AgentRow,
      execute: () => sql`SELECT * FROM agents WHERE is_default = 1`,
    })
    const insert = SqlSchema.findAll({
      Request: AgentRow,
      Result: Schema.Struct({ id: Schema.String }),
      execute: (r) =>
        sql`INSERT INTO agents ${sql.insert(r)} ON CONFLICT (name) DO NOTHING RETURNING id`,
    })
    const saveModelSettings = SqlSchema.findOneOption({
      Request: Schema.Struct({ name: Schema.String, modelSettings: json(AgentModelSettings) }),
      Result: AgentRow,
      execute: ({ name, modelSettings }) =>
        sql`UPDATE agents SET model_settings = ${modelSettings} WHERE name = ${name} RETURNING *`,
    })

    const get = (name: AgentName) =>
      byName(name).pipe(
        Effect.mapError(stateError),
        Effect.flatMap((found) =>
          found._tag === "Some"
            ? Effect.succeed(found.value)
            : Effect.fail(new AgentNotFound({ agent: name })),
        ),
      )

    /** To ask the agent something with no prompt: Claude Code answers only in a session. */
    const sessionWithNoWork = (name: AgentName) =>
      Effect.flatMap(get(name), ({ launch }) =>
        openAgentSession({
          launch,
          cwd: home.root,
          access: "read-only",
          recordUsage: () => Effect.void,
        }),
      )

    const saveFact = (
      name: AgentName,
      kind: (typeof SavedAgentFactRow.Type)["kind"],
      value: string,
    ) =>
      Effect.gen(function* () {
        const savedAt = DateTime.formatIso(yield* DateTime.now)
        yield* sql`INSERT INTO saved_agent_facts (agent_id, kind, value, saved_at)
          SELECT id, ${kind}, ${value}, ${savedAt} FROM agents WHERE name = ${name}
          ON CONFLICT (agent_id, kind)
          DO UPDATE SET value = excluded.value, saved_at = excluded.saved_at`
      }).pipe(Effect.ignore)

    const savedRows = SqlSchema.findAll({
      Request: Schema.String,
      Result: SavedAgentFactRow,
      execute: (agentId) => sql`SELECT * FROM saved_agent_facts WHERE agent_id = ${agentId}`,
    })

    /** A row from another version of Agent OS that does not decode counts as not saved. */
    const savedFactsOf = (name: AgentName) =>
      Effect.gen(function* () {
        const agent = yield* get(name)
        const rows = yield* savedRows(agent.id).pipe(Effect.mapError(stateError))
        const facts: { -readonly [Kind in keyof SavedAgentFacts]: SavedAgentFacts[Kind] } = {}
        for (const { kind, value, savedAt } of rows) {
          if (kind === "model_offer") {
            const offer = Schema.decodeOption(SavedModelOffer)(value)
            if (Option.isSome(offer)) facts.modelOffer = { offer: offer.value, savedAt }
          } else {
            const limits = Schema.decodeOption(SavedPlanLimits)(value)
            if (Option.isSome(limits)) facts.planLimits = { limits: limits.value, savedAt }
          }
        }
        return facts
      })

    return Agents.of({
      add: ({ name, launch }) =>
        Effect.gen(function* () {
          const taken = yield* byName(name).pipe(Effect.mapError(stateError))
          if (taken._tag === "Some") return yield* new AgentAlreadyExists({ agent: name })
          const chosen = launch ?? presetLaunch(name)
          if (chosen === undefined)
            return yield* new AgentStartError({
              command: name,
              reason: `no agent is known for "${name}": give its command`,
            })
          const handshake = yield* runtime.handshake(chosen)
          const id = AgentId.make(yield* ids.make("agent"))
          const addedAt = yield* DateTime.now
          return yield* Effect.gen(function* () {
            const counted = yield* sql<{ n: number }>`SELECT count(*) AS n FROM agents`
            const agent: Agent = {
              id,
              name,
              launch: chosen,
              ...handshake,
              addedAt,
              isDefault: (counted[0]?.n ?? 0) === 0,
              modelSettings: DEFAULT_AGENT_MODEL_SETTINGS,
            }
            const inserted = yield* insert(agent)
            // Added by another client between the check and here.
            if (inserted.length === 0) return yield* new AgentAlreadyExists({ agent: name })
            return agent
          }).pipe(
            sql.withTransaction,
            Effect.mapError((e) => (e instanceof AgentAlreadyExists ? e : stateError(e))),
          )
        }),

      list: all(undefined).pipe(Effect.mapError(stateError)),

      get,

      default: theDefault(undefined).pipe(
        Effect.mapError(stateError),
        Effect.flatMap((found) =>
          found._tag === "Some"
            ? Effect.succeed(found.value)
            : Effect.fail(new AgentNotFound({ agent: "default" })),
        ),
      ),

      remove: (name) =>
        Effect.gen(function* () {
          const rows = yield* sql<{ isDefault: number }>`
            DELETE FROM agents WHERE name = ${name} RETURNING is_default AS "isDefault"`
          if (rows.length === 0) return yield* new AgentNotFound({ agent: name })
          if (rows[0]?.isDefault === 1)
            yield* sql`UPDATE agents SET is_default = 1
              WHERE id = (SELECT id FROM agents ORDER BY id LIMIT 1)`
        }).pipe(
          sql.withTransaction,
          Effect.mapError((e) => (e instanceof AgentNotFound ? e : stateError(e))),
        ),

      changeModelSettings: (name, modelSettings) =>
        saveModelSettings({ name, modelSettings }).pipe(
          Effect.mapError(stateError),
          Effect.flatMap((saved) =>
            saved._tag === "Some"
              ? Effect.succeed(saved.value)
              : Effect.fail(new AgentNotFound({ agent: name })),
          ),
        ),

      modelOffer: (name) =>
        sessionWithNoWork(name).pipe(
          Effect.map(({ modelOffer }) => modelOffer ?? NO_MODEL_OFFER),
          Effect.scoped,
          Effect.tap((offer) =>
            Schema.encodeEffect(SavedModelOffer)(offer).pipe(
              Effect.flatMap((value) => saveFact(name, "model_offer", value)),
              Effect.ignore,
            ),
          ),
        ),

      planLimits: (name) =>
        sessionWithNoWork(name).pipe(
          Effect.flatMap(({ planLimits }) => planLimits ?? Effect.succeed(NO_PLAN_LIMITS)),
          Effect.scoped,
          Effect.tap((limits) =>
            Schema.encodeEffect(SavedPlanLimits)(limits).pipe(
              Effect.flatMap((value) => saveFact(name, "plan_limits", value)),
              Effect.ignore,
            ),
          ),
        ),

      savedFacts: savedFactsOf,
    })
  }),
)
