import { describe, expect, test } from "bun:test"
import {
  type Agent,
  type AgentId,
  type AgentName,
  type AgentUpdate,
  DEFAULT_AGENT_MODEL_SETTINGS,
  type DeviceId,
  type ProjectChatMessage,
  type ProjectChatReplyState,
  ProjectChatText,
  type ProjectId,
  type RequirementText,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Fiber, Layer, Option, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import {
  AgentAuthRequired,
  AgentNotFound,
  AgentProtocolError,
  AgentRuntime,
  Agents,
  type AgentTool,
  type ResumableSession,
  RunLog,
} from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { Scheduler } from "../../execution/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { Permissions } from "../../permission/index.ts"
import { ChangeManager, Planning } from "../../planning/index.ts"
import { AppRunCommands, AppRuns, Projects } from "../../project/index.ts"
import { RequirementRefinement, Requirements, RequirementsLive } from "../../requirement/index.ts"
import { Settings, SettingsSqlite } from "../../settings/index.ts"
import { Spending } from "../../spending/index.ts"
import { makeStateDatabaseForTests, ProjectStateStoreSqlite } from "../../state/index.ts"
import { ProjectChat } from "../ProjectChat.ts"
import { ProjectChatStore } from "../ProjectChatStore.ts"
import { ProposalCards } from "../ProposalCards.ts"
import { ProjectChatLive } from "./ProjectChatLive.ts"
import { ProjectChatStoreSqlite } from "./ProjectChatStoreSqlite.ts"
import { ProjectChatToolsLive } from "./ProjectChatToolsLive.ts"
import { ProposalCardsLive } from "./ProposalCardsLive.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const agent: Agent = {
  id: `agt_${ulid(3)}` as AgentId,
  name: "claude" as AgentName,
  launch: { _tag: "Acp", command: "fake-agent", args: [] },
  adapterName: "fake-agent",
  adapterVersion: "1.0.0",
  addedAt: DateTime.makeUnsafe(0),
  isDefault: true,
  modelSettings: DEFAULT_AGENT_MODEL_SETTINGS,
}
const say = (text: string) => ProjectChatText.make(text)

/** What the fake agent does in one reply. */
type Turn =
  | { readonly answer: string; readonly callsBeforeAnswer?: ReadonlyArray<[string, unknown]> }
  | { readonly fails: string }
  | { readonly neverEnds: true }
  | { readonly signedOut: true }

interface Seen {
  readonly prompts: Array<string>
  readonly resumed: Array<ResumableSession | undefined>
  readonly toolAnswers: Array<string>
}

const fakeAgent = (turns: Array<Turn>, seen: Seen, tokensInContext: number) =>
  Layer.succeed(AgentRuntime, {
    signInState: () => Effect.die("not used"),
    signIn: () => Effect.die("not used"),
    handshake: () => Effect.die("not used"),
    open: ({ resume, tools = [] }) =>
      Effect.sync(() => {
        seen.resumed.push(resume)
        const call = ([name, input]: [string, unknown]) =>
          Effect.gen(function* () {
            const tool = tools.find((one: AgentTool) => one.name === name)
            if (tool === undefined) return yield* Effect.die(`no tool ${name}`)
            const answer = yield* tool.run(input)
            seen.toolAnswers.push(
              answer._tag === "ToolGaveResult" ? answer.text : `refused: ${answer.reason}`,
            )
          })
        return {
          sessionId: "s1",
          conversation: resume === undefined ? ("New" as const) : ("Resumed" as const),
          toolSupport: "CanCallTools" as const,
          resumableSession: Effect.succeed({ sessionId: "s1", runningTotal: { totalTokens: 1 } }),
          tokensInContext: Effect.succeed(tokensInContext),
          prompt: (text: string) => {
            seen.prompts.push(text)
            const turn = turns.shift() ?? { answer: "ok" }
            if ("neverEnds" in turn) return Stream.never
            if ("signedOut" in turn) {
              return Stream.fail(new AgentAuthRequired({ command: "claude", methods: [] }))
            }
            if ("fails" in turn) {
              return Stream.fail(new AgentProtocolError({ reason: turn.fails }))
            }
            const updates: ReadonlyArray<AgentUpdate> = [
              { _tag: "Message", text: turn.answer },
              { _tag: "TurnEnded", stopReason: "end_turn", result: turn.answer },
            ]
            return Stream.fromEffectDrain(
              Effect.forEach(turn.callsBeforeAnswer ?? [], call, { discard: true }),
            ).pipe(Stream.concat(Stream.fromIterable(updates)))
          },
        }
      }),
  })

interface Options {
  readonly noAgent?: boolean
  readonly tokensInContext?: number
}

const run = <A, E>(
  turns: ReadonlyArray<Turn>,
  body: Effect.Effect<
    A,
    E,
    ProjectChat | ProjectChatStore | Requirements | ProposalCards | Settings
  >,
  options: Options = {},
) => {
  const seen: Seen = { prompts: [], resumed: [], toolAnswers: [] }
  const addProjectRow = Layer.effectDiscard(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO projects (id, repo, name, created_at, forge)
                 VALUES (${P}, '/work/app', 'app', '2026-12-29', '{}')`
    }),
  )
  const work = { pauses: 0, paused: false }
  const layer = ProjectChatLive.pipe(
    Layer.provide(ProjectChatToolsLive),
    Layer.provideMerge(ProposalCardsLive),
    Layer.provideMerge(SettingsSqlite),
    Layer.provideMerge(ProjectChatStoreSqlite),
    Layer.provideMerge(RequirementsLive),
    Layer.provideMerge(ProjectStateStoreSqlite),
    Layer.provide([
      addProjectRow,
      fakeAgent([...turns], seen, options.tokensInContext ?? 1000),
      Layer.mock(Agents)({
        default: options.noAgent
          ? Effect.fail(new AgentNotFound({ agent: "default" }))
          : Effect.succeed(agent),
      }),
      Layer.mock(Spending)({ recorderForNewRun: () => Effect.succeed(() => Effect.void) }),
      Layer.mock(Projects)({
        get: (id) =>
          Effect.succeed({ id, name: "app", path: "/work/app", forge: undefined, status: "ok" }),
      }),
      Layer.mock(Scheduler)({
        status: () =>
          Effect.sync(() => ({
            paused: work.paused,
            parallel: 1,
            inFlight: [],
            ...(work.paused ? { reason: { _tag: "PausedByUser" as const } } : {}),
          })),
        pause: () =>
          Effect.sync(() => {
            work.pauses += 1
            work.paused = true
            return { paused: true, parallel: 1, inFlight: [] }
          }),
      }),
      Layer.mock(RequirementRefinement)({}),
      Layer.mock(ChangeManager)({}),
      Layer.mock(Planning)({}),
      Layer.mock(AppRunCommands)({}),
      Layer.mock(Permissions)({
        overview: (project) =>
          Effect.succeed({ project, autonomy: "usual" as never, waitingRequests: [], rules: [] }),
      }),
      Layer.mock(AppRuns)({ statusOf: () => Effect.succeed({ _tag: "NotRunning" }) }),
      Layer.mock(RunLog)({}),
      IdGeneratorSeeded(1),
      Layer.succeed(DeviceIdentity, {
        deviceId: `dmn_${ulid(9)}` as DeviceId,
        name: "test",
        createdAt: new Date(0),
      }),
    ]),
    Layer.provide(makeStateDatabaseForTests()),
    Layer.provide(BunServices.layer),
  )
  return body.pipe(
    Effect.provide(layer),
    Effect.map((result) => ({ result, seen, work })),
    Effect.provide(TestClock.layer()),
    Effect.runPromise,
  )
}

/** The state of the reply when the agent stopped writing. */
const replyEnd = Effect.flatMap(ProjectChat, (chat) =>
  chat.watchReply(P).pipe(
    Stream.filter((state) => state._tag !== "AgentWritingReply"),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
  ),
)

const sendAndWait = (text: string) =>
  Effect.gen(function* () {
    const chat = yield* ProjectChat
    yield* chat.send(P, say(text))
    return yield* replyEnd
  })

const storedMessages = Effect.flatMap(ProjectChat, (chat) =>
  Effect.map(chat.messages(P), ({ messages }) => messages),
)

const inWords = ({ content }: ProjectChatMessage): string => {
  if (content._tag === "UserMessage" || content._tag === "AgentReply") {
    return `${content._tag}: ${content.text}`
  }
  return content._tag
}

const errorCodeOf = (state: ProjectChatReplyState) =>
  state._tag === "ReplyDidNotFinish" ? state.errorCode : state._tag

describe("ProjectChatLive", () => {
  test("the message and the reply of the agent are stored", async () => {
    const { result, seen } = await run(
      [{ answer: "All is done." }],
      Effect.andThen(sendAndWait("Where are we?"), storedMessages),
    )
    expect(result.map(inWords)).toEqual(["UserMessage: Where are we?", "AgentReply: All is done."])
    expect(seen.prompts[0]).toContain("Requirements: none yet")
    expect(seen.prompts[0]).toContain("User: Where are we?")
  })

  test("with no agent, nothing is stored", async () => {
    const { result } = await run(
      [],
      Effect.gen(function* () {
        const failed = yield* Effect.flip(sendAndWait("Hello"))
        return { failed, messages: yield* storedMessages }
      }),
      { noAgent: true },
    )
    expect(result.failed._tag).toBe("AgentNotFound")
    expect(result.messages).toEqual([])
  })

  test("a second message waits until the reply ends, or the user stops it", async () => {
    const { result } = await run(
      [{ neverEnds: true }],
      Effect.gen(function* () {
        const chat = yield* ProjectChat
        yield* chat.send(P, say("first"))
        const refused = yield* Effect.flip(chat.send(P, say("second")))
        yield* chat.stopReply(P)
        return { refused, end: yield* replyEnd }
      }),
    )
    expect(result.refused._tag).toBe("AgentStillWritesReply")
    expect(errorCodeOf(result.end)).toBe("StoppedByUser")
  })

  test("a failed reply keeps the message, and Try again answers it", async () => {
    const { result } = await run(
      [{ fails: "the model is not available" }, { answer: "Hi." }],
      Effect.gen(function* () {
        const chat = yield* ProjectChat
        const failed = yield* sendAndWait("Hello")
        const watching = yield* replyEnd.pipe(
          Effect.repeat({ until: (state) => state._tag === "WaitingForUserMessage" }),
          Effect.forkChild,
        )
        yield* chat.tryReplyAgain(P)
        yield* Fiber.join(watching)
        const nothingLeft = yield* Effect.flip(chat.tryReplyAgain(P))
        return { failed, nothingLeft, messages: yield* storedMessages }
      }),
    )
    expect(errorCodeOf(result.failed)).toBe("AgentProtocolError")
    expect(result.messages.map(inWords)).toEqual(["UserMessage: Hello", "AgentReply: Hi."])
    expect(result.nothingLeft._tag).toBe("NoMessageWithoutReply")
  })

  test("a signed-out agent says why the reply did not finish", async () => {
    const { result } = await run([{ signedOut: true }], sendAndWait("hi"))
    expect(errorCodeOf(result)).toBe("AgentAuthRequired")
    expect(result._tag === "ReplyDidNotFinish" && result.message).not.toBe("")
  })

  test("the next reply resumes the session and says only what is new", async () => {
    const { seen } = await run(
      [{ answer: "one" }, { answer: "two" }],
      Effect.andThen(sendAndWait("first"), sendAndWait("second")),
    )
    expect(seen.resumed.map((session) => session?.sessionId)).toEqual([undefined, "s1"])
    expect(seen.prompts[1]).toContain("User: second")
    expect(seen.prompts[1]).not.toContain("User: first")
  })

  test("after one hour, a new session starts from the stored chat", async () => {
    const { seen } = await run(
      [{ answer: "one" }, { answer: "two" }],
      Effect.gen(function* () {
        yield* sendAndWait("first")
        yield* TestClock.adjust("61 minutes")
        yield* sendAndWait("second")
      }),
    )
    expect(seen.resumed).toEqual([undefined, undefined])
    expect(seen.prompts[1]).toContain("User: first")
  })

  test("a session with a full context is not resumed", async () => {
    const { seen } = await run(
      [{ answer: "one" }, { answer: "two" }],
      Effect.andThen(sendAndWait("first"), sendAndWait("second")),
      { tokensInContext: 100_001 },
    )
    expect(seen.resumed).toEqual([undefined, undefined])
  })

  test("a draft that the agent starts has the words of the user", async () => {
    const { result } = await run(
      [{ answer: "Started.", callsBeforeAnswer: [["start_requirement", { ask: "Add X" }]] }],
      Effect.gen(function* () {
        yield* sendAndWait("please do X")
        const requirements = yield* (yield* Requirements).list(P)
        return { requirements, messages: yield* storedMessages }
      }),
    )
    expect(result.requirements.map(({ text }) => text)).toEqual([
      "Add X\n\nIn your words: please do X" as RequirementText,
    ])
    expect(result.messages.map(inWords)).toEqual([
      "UserMessage: please do X",
      "DraftStarted",
      "AgentReply: Started.",
    ])
  })

  test("Try again does not start the same draft twice", async () => {
    const startTwice: ReadonlyArray<[string, unknown]> = [["start_requirement", { ask: "Add X" }]]
    const { result, seen } = await run(
      [
        { answer: "", callsBeforeAnswer: startTwice },
        { answer: "Started.", callsBeforeAnswer: startTwice },
      ],
      Effect.gen(function* () {
        const chat = yield* ProjectChat
        yield* sendAndWait("please do X")
        yield* chat.tryReplyAgain(P)
        yield* replyEnd
        return yield* (yield* Requirements).list(P)
      }),
    )
    expect(result).toHaveLength(1)
    expect(seen.toolAnswers[1]).toStartWith("refused:")
  })

  test("the tools read the requirements of the project", async () => {
    const { seen } = await run(
      [
        {
          answer: "One draft.",
          callsBeforeAnswer: [
            ["list_requirements", {}],
            ["read_requirement", { number: 9 }],
          ],
        },
      ],
      Effect.gen(function* () {
        yield* (yield* Requirements).add(P, "Add login" as RequirementText)
        yield* sendAndWait("What is there?")
      }),
    )
    expect(seen.toolAnswers[0]).toContain('"requirement":"REQ-1"')
    expect(seen.toolAnswers[1]).toBe("refused: no REQ-9")
  })

  test("a message with no reply and no running reply says that Agent OS stopped", async () => {
    const { result } = await run(
      [],
      Effect.gen(function* () {
        yield* (yield* ProjectChatStore).append(P, { _tag: "UserMessage", text: say("Hello") })
        return yield* replyEnd
      }),
    )
    expect(errorCodeOf(result)).toBe("DaemonStopped")
  })
})

const proposeOneAgentAtOnce: Turn = {
  answer: "Look at the card.",
  callsBeforeAnswer: [["propose_setting", { key: "execution.parallel", value: "1" }]],
}

const cardsOfTheChat = Effect.map(storedMessages, (messages) =>
  messages.flatMap(({ content }) => (content._tag === "Proposal" ? [content.card] : [])),
)

const proposedCard = Effect.gen(function* () {
  yield* sendAndWait("One agent at a time, please")
  const [card] = yield* cardsOfTheChat
  return card ?? (yield* Effect.die("no card"))
})

const agentsAtOnce = Effect.gen(function* () {
  return (yield* (yield* Settings).get)["execution.parallel"]
})

describe("Cards of the project chat", () => {
  test("a proposal changes nothing until the click, and the click changes it once", async () => {
    const { result } = await run(
      [proposeOneAgentAtOnce],
      Effect.gen(function* () {
        const cards = yield* ProposalCards
        const card = yield* proposedCard
        const before = yield* agentsAtOnce
        const clicks = yield* Effect.all(
          [Effect.result(cards.confirm(card.id)), Effect.result(cards.confirm(card.id))],
          { concurrency: "unbounded" },
        )
        return { before, clicks, after: yield* agentsAtOnce, shown: yield* cardsOfTheChat }
      }),
    )
    expect(result.before).toBe(2)
    expect(result.after).toBe(1)
    expect(result.clicks.map(({ _tag }) => _tag).sort()).toEqual(["Failure", "Success"])
    expect(result.shown.map(({ status }) => status._tag)).toEqual(["ChangeMade"])
  })

  test("a card is out of date when its value changed before the click", async () => {
    const { result } = await run(
      [proposeOneAgentAtOnce],
      Effect.gen(function* () {
        const card = yield* proposedCard
        yield* (yield* Settings).set("execution.parallel", "5")
        const answered = yield* (yield* ProposalCards).confirm(card.id)
        return { answered, after: yield* agentsAtOnce }
      }),
    )
    expect(result.answered.status._tag).toBe("OutOfDate")
    expect(result.after).toBe(5)
  })

  test("a declined card cannot be confirmed", async () => {
    const { result } = await run(
      [proposeOneAgentAtOnce],
      Effect.gen(function* () {
        const cards = yield* ProposalCards
        const card = yield* proposedCard
        const declined = yield* cards.decline(card.id)
        const refused = yield* Effect.flip(cards.confirm(card.id))
        return { declined, refused, after: yield* agentsAtOnce }
      }),
    )
    expect(result.declined.status._tag).toBe("DeclinedByUser")
    expect(result.refused._tag).toBe("ProposalCardNotWaiting")
    expect(result.after).toBe(2)
  })

  test("the same proposal twice makes one card", async () => {
    const { result } = await run(
      [proposeOneAgentAtOnce, proposeOneAgentAtOnce],
      Effect.gen(function* () {
        yield* sendAndWait("One agent at a time")
        yield* sendAndWait("Please")
        return yield* cardsOfTheChat
      }),
    )
    expect(result).toHaveLength(1)
  })

  test("a change that fails keeps the card waiting", async () => {
    const { result } = await run(
      [
        {
          answer: "Look at the card.",
          callsBeforeAnswer: [["propose_setting", { key: "execution.leaseSeconds", value: "30" }]],
        },
      ],
      Effect.gen(function* () {
        const card = yield* proposedCard
        const failed = yield* Effect.flip((yield* ProposalCards).confirm(card.id))
        return { failed, shown: yield* cardsOfTheChat }
      }),
    )
    expect(result.failed._tag).toBe("ProposedChangeFailed")
    expect(result.shown.map(({ status }) => status._tag)).toEqual(["WaitingForUser"])
  })

  test("a pause from the chat happens at once, and only once", async () => {
    const pause: Turn = { answer: "Paused.", callsBeforeAnswer: [["pause_work", {}]] }
    const { result, work } = await run(
      [pause, pause],
      Effect.gen(function* () {
        yield* sendAndWait("Stop the work")
        yield* sendAndWait("Stop it")
        return yield* storedMessages
      }),
    )
    expect(work.pauses).toBe(1)
    expect(result.filter(({ content }) => content._tag === "WorkPausedFromChat")).toHaveLength(1)
  })
})
