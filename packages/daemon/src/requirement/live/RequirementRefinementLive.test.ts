import { describe, expect, test } from "bun:test"
import {
  type Agent,
  type AgentAccess,
  type AgentId,
  type AgentLaunch,
  type AgentName,
  type AgentUpdate,
  type AgentWork,
  DEFAULT_AGENT_MODEL_SETTINGS,
  type DeviceId,
  type ProjectId,
  ProjectNotFound,
  type RepoPath,
  type RequirementId,
  type RequirementMessageText,
  type RequirementText,
  type RequirementVersion,
  type StopReason,
  type TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer, Option, Ref, Stream } from "effect"
import { AgentNotFound, AgentRuntime, Agents, type ResumableSession } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { ChangeManager, ChangeManagerLive } from "../../planning/index.ts"
import { Projects } from "../../project/index.ts"
import { Spending } from "../../spending/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import {
  RequirementChatSessionsSqlite,
  RequirementRefinementLive,
  RequirementsLive,
} from "../index.ts"
import { RequirementChatSessions } from "../RequirementChatSessions.ts"
import { RequirementRefinement } from "../RequirementRefinement.ts"
import { Requirements } from "../Requirements.ts"
import { nextMessagePrompt, REFINEMENT_OUTPUT_SCHEMA } from "./RequirementRefinementLive.ts"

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
  modelSettings: DEFAULT_AGENT_MODEL_SETTINGS,
}

/** One scripted turn: the `TurnEnded` the fake agent gives. */
interface Turn {
  readonly result?: string
  readonly stopReason?: StopReason
}

interface Seen {
  readonly opens: Array<{
    launch: AgentLaunch
    cwd: string
    access: AgentAccess
    resume?: ResumableSession
  }>
  readonly prompts: Array<{ text: string; outputSchema: unknown }>
  readonly runs: Array<{ agent: AgentName; work: AgentWork }>
  closed: number
}

const SESSION: ResumableSession = { sessionId: "s1", runningTotal: { totalTokens: 100 } }

/** A fake agent that can resume: each prompt takes the next scripted turn. */
const fakeRuntime = (script: Ref.Ref<ReadonlyArray<Turn>>, seen: Seen) =>
  Layer.succeed(AgentRuntime, {
    signInState: () => Effect.die("not used"),
    signIn: () => Effect.die("not used"),
    handshake: () => Effect.die("not used"),
    open: (input) =>
      Effect.gen(function* () {
        const { launch, cwd, access, resume } = input
        seen.opens.push({ launch, cwd, access, ...(resume === undefined ? {} : { resume }) })
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            seen.closed++
          }),
        )
        return {
          sessionId: "s1",
          conversation: resume === undefined ? "New" : "Resumed",
          resumableSession: Effect.succeed(SESSION),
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
                const chunks = (turn?.result ?? "partial").match(/[\s\S]{1,7}/g) ?? []
                return Stream.make<ReadonlyArray<AgentUpdate>>(
                  { _tag: "Thought", text: "thinking" },
                  ...chunks.map((text): AgentUpdate => ({ _tag: "Message", text })),
                  end,
                )
              }),
            ),
        }
      }),
  })

const run = <A, E>(
  turns: ReadonlyArray<Turn>,
  body: Effect.Effect<
    A,
    E,
    RequirementRefinement | Requirements | ProjectStateStore | ChangeManager
  >,
  options: {
    readonly noAgent?: boolean
    readonly sessions?: typeof RequirementChatSessionsSqlite
  } = {},
) => {
  const seen: Seen = { opens: [], prompts: [], runs: [], closed: 0 }
  return Effect.gen(function* () {
    const script = yield* Ref.make(turns)
    const result = yield* body.pipe(
      Effect.provide(
        Layer.mergeAll(RequirementRefinementLive, RequirementsLive).pipe(
          Layer.provide(options.sessions ?? RequirementChatSessionsSqlite),
          Layer.provideMerge(ChangeManagerLive),
          Layer.provideMerge(ProjectStateStoreSqlite),
          Layer.provide([
            fakeRuntime(script, seen),
            Layer.mock(Agents)({
              default: options.noAgent
                ? Effect.fail(new AgentNotFound({ agent: "default" }))
                : Effect.succeed(agent),
            }),
            Layer.mock(Spending)({
              recorderForNewRun: ({ agent, work }) =>
                Effect.sync(() => {
                  seen.runs.push({ agent, work })
                  return () => Effect.void
                }),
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

/** One chat turn to its end: the turn in `ChatTurnFinished`. */
const finishedTurn = (
  f: RequirementRefinement["Service"],
  project: ProjectId,
  id: RequirementId,
  text: RequirementMessageText,
) =>
  f.chat(project, id, text).pipe(
    Stream.runLast,
    Effect.map((last) =>
      Option.match(last, {
        onSome: (update) => (update._tag === "ChatTurnFinished" ? update.turn : undefined),
        onNone: () => undefined,
      }),
    ),
  )

/** A new draft requirement "Add login". */
const draft = Effect.gen(function* () {
  const r = yield* Requirements
  return (yield* r.add(P, "Add login" as RequirementText)).id
})

const turnJson = (reply: string, withForm = false) =>
  JSON.stringify(withForm ? { reply, structured } : { reply })

const TASK = `tsk_${ulid(5)}` as TaskId

/** A locked requirement "Add login" with one planned task, TASK. */
const plannedRequirement = (f: RequirementRefinement["Service"]) =>
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    const id = yield* draft
    yield* finishedTurn(f, P, id, msg("Magic link"))
    yield* f.lock(P, id)
    yield* state.applyChange(
      P,
      {
        type: "task.planned",
        payload: {
          task: TASK,
          requirement: id,
          version: 1 as RequirementVersion,
          spec: {
            title: "Magic link",
            instructions: "",
            acceptanceCriteria: [],
            provides: [],
            needs: [],
            uses: [],
            alters: [],
            writes: ["src/login.ts" as RepoPath],
          },
        },
      },
      { kind: "daemon", id: DEVICE },
    )
    return id
  })

describe("RequirementRefinementLive", () => {
  test("chat: a read-only session in the repo per turn; messages and the form are stored", async () => {
    const { result, seen } = await run(
      [{ result: turnJson("Password or magic link?") }, { result: turnJson("Clear.", true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        const first = yield* finishedTurn(f, P, id, msg("Add login with email"))
        const state = yield* ProjectStateStore
        const afterFirst = yield* state.requirement(P, id)
        const second = yield* finishedTurn(f, P, id, msg("Magic link, 30 days"))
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
      { launch, cwd: "/work/app", access: "read-only", resume: SESSION },
    ])
    expect(seen.closed).toBe(2)
    const chat = {
      agent: agent.name,
      work: { _tag: "RequirementChat" as const, requirement: result.requirement.id },
    }
    expect(seen.runs).toEqual([chat, chat])
    expect(seen.prompts.map((p) => p.outputSchema)).toEqual([
      REFINEMENT_OUTPUT_SCHEMA,
      REFINEMENT_OUTPUT_SCHEMA,
    ])
    expect(seen.prompts[0]?.text).toContain("Requirement (the user's first text): Add login")
    expect(seen.prompts[1]?.text).toBe(nextMessagePrompt(msg("Magic link, 30 days")))
  })

  test("chat: after a reply that failed, a new session gets the whole chat", async () => {
    const { seen } = await run(
      [
        { result: turnJson("Password or magic link?") },
        { stopReason: "cancelled" },
        { result: turnJson("Clear.") },
      ],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        yield* finishedTurn(f, P, id, msg("Add login with email"))
        yield* Effect.flip(finishedTurn(f, P, id, msg("Magic link")))
        yield* finishedTurn(f, P, id, msg("Magic link, 30 days"))
      }),
    )
    expect(seen.opens.map(({ resume }) => resume)).toEqual([undefined, SESSION, undefined])
    expect(seen.prompts[2]?.text).toContain(
      "User: Add login with email\nYou: Password or magic link?\nUser: Magic link\nUser: Magic link, 30 days",
    )
  })

  test("chat: a turn that stops before it takes the session loses no stored message", async () => {
    let takes = 0
    const takeStopsOnSecondTurn = Layer.effect(
      RequirementChatSessions,
      Effect.gen(function* () {
        const real = yield* RequirementChatSessions
        return RequirementChatSessions.of({
          ...real,
          take: (...input) =>
            Effect.suspend(() => (++takes === 2 ? Effect.die("stop") : real.take(...input))),
        })
      }),
    ).pipe(Layer.provide(RequirementChatSessionsSqlite))
    const { result: messages, seen } = await run(
      [{ result: turnJson("One") }, { result: turnJson("Two") }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        yield* finishedTurn(f, P, id, msg("first"))
        yield* Effect.exit(finishedTurn(f, P, id, msg("only magic links")))
        yield* finishedTurn(f, P, id, msg("30 days"))
        return yield* f.messages(P, id)
      }),
      { sessions: takeStopsOnSecondTurn },
    )
    const allPrompts = seen.prompts.map(({ text }) => text).join("\n")
    const unknownToAgent = messages.filter((m) => m.role === "user" && !allPrompts.includes(m.text))
    expect(unknownToAgent).toEqual([])
  })

  test("chat: a session that missed a message is not continued", async () => {
    const { seen } = await run(
      [
        { result: turnJson("Password or magic link?") },
        { result: turnJson("Clear.") },
        { result: turnJson("Ok.") },
      ],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        const replyWhileAnotherMessageComes = f.chat(P, id, msg("Add login")).pipe(
          Stream.zipWithIndex,
          Stream.tap(([, i]) =>
            i === 0 ? Effect.asVoid(finishedTurn(f, P, id, msg("With email"))) : Effect.void,
          ),
          Stream.runDrain,
        )
        yield* replyWhileAnotherMessageComes
        yield* finishedTurn(f, P, id, msg("Magic link"))
      }),
    )
    expect(seen.opens).toHaveLength(3)
    expect(seen.prompts[2]?.text).toContain("User: Add login")
    expect(seen.prompts[2]?.text).toContain("User: With email")
  })

  test("chat: the reply goes out while the agent writes it, then the finished turn", async () => {
    const { result } = await run(
      [{ result: turnJson('Use a "magic link"?\nOr a password?', true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        const updates = yield* Stream.runCollect(f.chat(P, id, msg("Add login")))
        return Array.from(updates)
      }),
    )
    const writing = result.flatMap((u) => (u._tag === "AgentWritingReply" ? [u.textSoFar] : []))
    const finalReply = 'Use a "magic link"?\nOr a password?'
    expect(writing.length).toBeGreaterThan(1)
    expect(writing.every((text, i) => i === 0 || text.startsWith(writing[i - 1] ?? ""))).toBe(true)
    expect(writing.every((text) => finalReply.startsWith(text))).toBe(true)
    expect(result.at(-1)).toEqual({
      _tag: "ChatTurnFinished",
      turn: { reply: msg(finalReply), structured },
    })
  })

  test("bad answers: AgentProtocolError; the user message stays, no agent message", async () => {
    const { result } = await run(
      [{ result: "not json" }, { result: turnJson("ok"), stopReason: "cancelled" }, {}],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const id = yield* draft
        const errors = [
          yield* Effect.flip(finishedTurn(f, P, id, msg("one"))),
          yield* Effect.flip(finishedTurn(f, P, id, msg("two"))),
          yield* Effect.flip(finishedTurn(f, P, id, msg("three"))),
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
          error: yield* Effect.flip(finishedTurn(f, P, id, msg("hi"))),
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
        yield* finishedTurn(f, P, id, msg("Magic link"))
        const locked = yield* f.lock(P, id)
        return {
          notStructured,
          locked,
          chat: yield* Effect.flip(finishedTurn(f, P, id, msg("more"))),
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

  test("discardDraft: the draft is over, and its chat stays; a locked requirement is not discarded", async () => {
    const { result } = await run(
      [{ result: turnJson("Clear.", true) }, { result: turnJson("Clear.", true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const unwanted = yield* draft
        yield* finishedTurn(f, P, unwanted, msg("Magic link"))
        const discarded = yield* f.discardDraft(P, unwanted)
        const locked = yield* draft
        yield* finishedTurn(f, P, locked, msg("Magic link"))
        yield* f.lock(P, locked)
        return {
          discarded: discarded.status,
          messages: (yield* f.messages(P, unwanted)).length,
          refused: [
            yield* Effect.flip(finishedTurn(f, P, unwanted, msg("more"))),
            yield* Effect.flip(f.lock(P, unwanted)),
            yield* Effect.flip(f.discardDraft(P, unwanted)),
            yield* Effect.flip(f.discardDraft(P, locked)),
          ].map((e) => e._tag),
        }
      }),
    )
    expect(result).toEqual({
      discarded: "discarded",
      messages: 2,
      refused: ["RequirementLocked", "RequirementLocked", "RequirementLocked", "RequirementLocked"],
    })
  })

  test("discardDraft of a change: the older requirement goes on", async () => {
    const { result } = await run(
      [{ result: turnJson("Clear.", true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const changes = yield* ChangeManager
        const state = yield* ProjectStateStore
        const old = yield* plannedRequirement(f)
        const change = yield* changes.startChange(P, old, "Allow passwords" as RequirementText)
        yield* f.discardDraft(P, change.id)
        return {
          old: (yield* state.requirement(P, old)).status,
          task: (yield* state.task(P, TASK)).status,
        }
      }),
    )
    expect(result).toEqual({ old: "planned", task: "planned" })
  })

  test("unknown requirement or project", async () => {
    const unknown = `req_${ulid(7)}` as RequirementId
    const { result } = await run(
      [],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        return [
          yield* Effect.flip(finishedTurn(f, P, unknown, msg("hi"))),
          yield* Effect.flip(f.messages(P, unknown)),
          yield* Effect.flip(f.lock(P, unknown)),
          yield* Effect.flip(finishedTurn(f, `prj_${ulid(2)}` as ProjectId, unknown, msg("hi"))),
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

  test("change: each turn starts from the older form; lock discards the old work and replaces it", async () => {
    const { result, seen } = await run(
      [{ result: turnJson("Clear.", true) }, { result: turnJson("Passwords too.", true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const changes = yield* ChangeManager
        const state = yield* ProjectStateStore
        const old = yield* plannedRequirement(f)
        const change = yield* changes.startChange(P, old, "Allow passwords too" as RequirementText)
        const oldWhileChatting = (yield* state.requirement(P, old)).status
        yield* finishedTurn(f, P, change.id, msg("Allow passwords too"))
        const locked = yield* f.lock(P, change.id)
        const replaced = yield* state.requirement(P, old)
        return {
          replaces: change.replaces,
          oldWhileChatting,
          locked: locked.status,
          replaced: { status: replaced.status, replacedBy: replaced.replacedBy },
          task: (yield* state.task(P, TASK)).status,
          newId: change.id,
        }
      }),
    )
    expect(result).toMatchObject({
      oldWhileChatting: "planned",
      locked: "locked",
      replaced: { status: "replaced", replacedBy: result.newId },
      task: "discarded",
    })
    expect(result.replaces).toBeDefined()
    expect(seen.prompts[1]?.text).toContain("This requirement replaces an older one")
    expect(seen.prompts[1]?.text).toContain(`Older structured form: ${JSON.stringify(structured)}`)
  })

  test("change: lock is refused when the old one was cancelled meanwhile; nothing is locked", async () => {
    const { result } = await run(
      [{ result: turnJson("Clear.", true) }, { result: turnJson("Ok.", true) }],
      Effect.gen(function* () {
        const f = yield* RequirementRefinement
        const changes = yield* ChangeManager
        const state = yield* ProjectStateStore
        const old = yield* plannedRequirement(f)
        const change = yield* changes.startChange(P, old, "Allow passwords" as RequirementText)
        yield* finishedTurn(f, P, change.id, msg("Allow passwords"))
        yield* changes.cancel(P, old)
        const refused = yield* Effect.flip(f.lock(P, change.id))
        return { refused, status: (yield* state.requirement(P, change.id)).status }
      }),
    )
    expect(result.refused).toMatchObject({
      _tag: "RequirementCannotBeReplaced",
      status: "cancelled",
    })
    expect(result.status).toBe("draft")
  })
})
