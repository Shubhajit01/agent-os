import { describe, expect, test } from "bun:test"
import {
  type Agent,
  type AgentAccess,
  type AgentId,
  type AgentLaunch,
  type AgentName,
  type AgentUpdate,
  type DeviceId,
  type ProjectId,
  ProjectNotFound,
  type RequirementId,
  type RequirementMessageText,
  type RequirementText,
  type StopReason,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Ref, Stream } from "effect"
import { AgentNotFound, AgentRuntime, Agents } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { RequirementRefinementLive, RequirementsLive } from "../index.ts"
import { RequirementRefinement } from "../RequirementRefinement.ts"
import { Requirements } from "../Requirements.ts"
import { REFINEMENT_OUTPUT_SCHEMA } from "./RequirementRefinementLive.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const DEVICE = `dmn_${ulid(9)}` as DeviceId
const msg = (s: string) => s as RequirementMessageText
const structured = {
  goal: "Users log in with an email magic link",
  acceptanceCriteria: ["A link logs the user in"],
  constraints: ["Session lasts 30 days"],
  outOfScope: ["Passwords"],
}
const launch: AgentLaunch = { _tag: "Acp", command: "fake-agent", args: [] }
const agent: Agent = {
  id: `agt_${ulid(3)}` as AgentId,
  name: "claude" as AgentName,
  launch,
  adapterName: "fake-agent",
  adapterVersion: "1.0.0",
  addedAt: DateTime.makeUnsafe(0),
  isDefault: true,
}

/** One scripted turn: the `TurnEnded` the fake agent gives. */
interface Turn {
  readonly result?: string
  readonly stopReason?: StopReason
}

interface Seen {
  readonly opens: Array<{ launch: AgentLaunch; cwd: string; access: AgentAccess }>
  readonly prompts: Array<{ text: string; outputSchema: unknown }>
  closed: number
}

/** A fake agent: each prompt takes the next scripted turn. */
const fakeRuntime = (script: Ref.Ref<ReadonlyArray<Turn>>, seen: Seen) =>
  Layer.succeed(AgentRuntime, {
    handshake: () => Effect.die("not used"),
    open: (input) =>
      Effect.gen(function* () {
        seen.opens.push({ launch: input.launch, cwd: input.cwd, access: input.access })
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            seen.closed++
          }),
        )
        return {
          sessionId: "s1",
          prompt: (text, options) =>
            Stream.unwrap(
              Effect.gen(function* () {
                seen.prompts.push({ text, outputSchema: options?.outputSchema })
                const [turn, ...rest] = yield* Ref.get(script)
                yield* Ref.set(script, rest)
                const end: AgentUpdate = {
                  _tag: "TurnEnded",
                  stopReason: turn?.stopReason ?? "end_turn",
                  ...(turn?.result === undefined ? {} : { result: turn.result }),
                }
                return Stream.make<ReadonlyArray<AgentUpdate>>(
                  { _tag: "Thought", text: "thinking" },
                  { _tag: "Message", text: "partial" },
                  end,
                )
              }),
            ),
        }
      }),
  })

const run = <A, E>(
  turns: ReadonlyArray<Turn>,
  body: Effect.Effect<A, E, RequirementRefinement | Requirements | ProjectStateStore>,
  options: { readonly noAgent?: boolean } = {},
) => {
  const seen: Seen = { opens: [], prompts: [], closed: 0 }
  return Effect.gen(function* () {
    const script = yield* Ref.make(turns)
    const result = yield* body.pipe(
      Effect.provide(
        Layer.mergeAll(RequirementRefinementLive, RequirementsLive).pipe(
          Layer.provideMerge(ProjectStateStoreSqlite),
          Layer.provide([
            fakeRuntime(script, seen),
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
    )
    return { result, seen }
  }).pipe(Effect.runPromise)
}

/** A new draft requirement "Add login". */
const draft = Effect.gen(function* () {
  const r = yield* Requirements
  return (yield* r.add(P, "Add login" as RequirementText)).id
})

const turnJson = (reply: string, withForm = false) =>
  JSON.stringify(withForm ? { reply, structured } : { reply })

describe("RequirementRefinementLive", () => {
  test("chat: a read-only session in the repo per turn; messages and the form are stored", async () => {
    const { result, seen } = await run(
      [{ result: turnJson("Password or magic link?") }, { result: turnJson("Clear.", true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        const first = yield* f.chat(P, id, msg("Add login with email"))
        const state = yield* ProjectStateStore
        const afterFirst = yield* state.requirement(P, id)
        const second = yield* f.chat(P, id, msg("Magic link, 30 days"))
        return {
          first,
          second,
          afterFirst,
          requirement: yield* state.requirement(P, id),
          messages: (yield* f.messages(P, id)).map((m) => [m.seq, m.role, m.text as string]),
        }
      }),
    )
    expect(result.first).toEqual({ reply: msg("Password or magic link?") })
    expect(result.afterFirst.structured).toBeUndefined()
    expect(result.second).toEqual({ reply: msg("Clear."), structured })
    expect(result.requirement).toMatchObject({ status: "draft", structured })
    expect(result.messages).toEqual([
      [1, "user", "Add login with email"],
      [2, "agent", "Password or magic link?"],
      [3, "user", "Magic link, 30 days"],
      [4, "agent", "Clear."],
    ])
    expect(seen.opens).toEqual([
      { launch, cwd: "/work/app", access: "read-only" },
      { launch, cwd: "/work/app", access: "read-only" },
    ])
    expect(seen.closed).toBe(2)
    expect(seen.prompts.map((p) => p.outputSchema)).toEqual([
      REFINEMENT_OUTPUT_SCHEMA,
      REFINEMENT_OUTPUT_SCHEMA,
    ])
    // The second turn replays the whole chat: a new session has no memory.
    const second = seen.prompts[1]?.text ?? ""
    expect(second).toContain("Requirement (the user's first text): Add login")
    expect(second).toContain(
      "User: Add login with email\nYou: Password or magic link?\nUser: Magic link, 30 days",
    )
  })

  test("bad answers: AgentProtocolError; the user message stays, no agent message", async () => {
    const { result } = await run(
      [{ result: "not json" }, { result: turnJson("ok"), stopReason: "cancelled" }, {}],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        const errors = [
          yield* Effect.flip(f.chat(P, id, msg("one"))),
          yield* Effect.flip(f.chat(P, id, msg("two"))),
          yield* Effect.flip(f.chat(P, id, msg("three"))),
        ]
        return { errors, roles: (yield* f.messages(P, id)).map((m) => m.role) }
      }),
    )
    expect(result.errors.map((e) => e._tag)).toEqual([
      "AgentProtocolError",
      "AgentProtocolError",
      "AgentProtocolError",
    ])
    expect(result.roles).toEqual(["user", "user", "user"])
  })

  test("no agent: AgentNotFound and nothing stored", async () => {
    const { result, seen } = await run(
      [],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        return {
          error: yield* Effect.flip(f.chat(P, id, msg("hi"))),
          messages: yield* f.messages(P, id),
        }
      }),
      { noAgent: true },
    )
    expect(result.error).toMatchObject({ _tag: "AgentNotFound" })
    expect(result.messages).toEqual([])
    expect(seen.opens).toEqual([])
  })

  test("lock: needs a form; then locked, and chat and lock give RequirementLocked", async () => {
    const { result, seen } = await run(
      [{ result: turnJson("Clear.", true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        const notStructured = yield* Effect.flip(f.lock(P, id))
        yield* f.chat(P, id, msg("Magic link"))
        const locked = yield* f.lock(P, id)
        return {
          notStructured,
          locked,
          chat: yield* Effect.flip(f.chat(P, id, msg("more"))),
          again: yield* Effect.flip(f.lock(P, id)),
          messages: (yield* f.messages(P, id)).length,
        }
      }),
    )
    expect(result.notStructured).toMatchObject({ _tag: "NotStructured" })
    expect(result.locked).toMatchObject({ status: "locked", structured })
    expect(result.chat).toMatchObject({ _tag: "RequirementLocked" })
    expect(result.again).toMatchObject({ _tag: "RequirementLocked" })
    expect(result.messages).toBe(2)
    expect(seen.opens.length).toBe(1)
  })

  test("unknown requirement or project", async () => {
    const unknown = `req_${ulid(7)}` as RequirementId
    const { result } = await run(
      [],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        return [
          yield* Effect.flip(f.chat(P, unknown, msg("hi"))),
          yield* Effect.flip(f.messages(P, unknown)),
          yield* Effect.flip(f.lock(P, unknown)),
          yield* Effect.flip(f.chat(`prj_${ulid(2)}` as ProjectId, unknown, msg("hi"))),
        ].map((e) => e._tag)
      }),
    )
    expect(result).toEqual([
      "RequirementNotFound",
      "RequirementNotFound",
      "RequirementNotFound",
      "ProjectNotFound",
    ])
  })
})
