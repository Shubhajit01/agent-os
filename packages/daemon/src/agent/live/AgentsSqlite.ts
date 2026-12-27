import {
  AGENT_PRESETS,
  Agent,
  AgentId,
  AgentLaunch,
  type AgentModelOffer,
  AgentModelSettings,
  type AgentName,
  DEFAULT_AGENT_MODEL_SETTINGS,
  type PlanLimits,
} from "@agent-os/domain"
import { DateTime, Effect, Layer, Schema } from "effect"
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

/** The adapter of a known agent name (own keys only: `constructor` is a valid name too). */
const presetLaunch = (name: AgentName): AgentLaunch | undefined =>
  Object.hasOwn(AGENT_PRESETS, name) ? AGENT_PRESETS[name]?.launch : undefined

/**
 * `Agents` on the `agents` table of the state database.
 * - `add`: name taken: `AgentAlreadyExists`. No launch and no preset: `AgentStartError`. Then
 *   `AgentRuntime.handshake`; only after it: one insert, default when it is the first agent.
 * - `remove`: one transaction; a removed default passes to the oldest agent left.
 * - `changeModelSettings`: one update of the `model_settings` JSON column.
 * - `modelOffer`, `planLimits`: a session in the Agent OS home folder, with no prompt.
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
        Effect.map(sessionWithNoWork(name), ({ modelOffer }) => modelOffer ?? NO_MODEL_OFFER).pipe(
          Effect.scoped,
        ),

      planLimits: (name) =>
        Effect.flatMap(
          sessionWithNoWork(name),
          ({ planLimits }) => planLimits ?? Effect.succeed(NO_PLAN_LIMITS),
        ).pipe(Effect.scoped),
    })
  }),
)
