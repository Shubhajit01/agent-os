import { describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AGENT_PRESETS,
  type AgentAccess,
  type AgentLaunch,
  type AgentUpdate,
  type AgentUsage,
  type ModelInUse,
  type RequestedToolCall,
  type SessionModelRequest,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Deferred, Duration, Effect, Exit, Layer, Option, Schema, Stream } from "effect"
import { AgentAdapters } from "../AgentAdapters.ts"
import { AgentRuntime, type PromptOptions, type ResumableSession } from "../AgentRuntime.ts"
import type { AgentTool } from "../AgentTool.ts"
import { agentJsonTurn } from "./AgentJsonTurn.ts"
import { installHint, makeAgentRuntimeAcp } from "./AgentRuntimeAcp.ts"

const FAKE = join(import.meta.dir, "fixtures", "fake-acp-agent.ts")
const fake = (mode: string): AgentLaunch => ({
  _tag: "Acp",
  command: process.execPath,
  args: [FAKE, mode],
})

/** No adapter installed by Agent OS: the search path is the PATH of this process. */
const NoInstalledAdapters = Layer.succeed(AgentAdapters, {
  commandSearchPath: process.env.PATH ?? "",
  needsInstall: () => Effect.succeed(false),
  install: () => Effect.void,
})

const layer = makeAgentRuntimeAcp({ timeout: Duration.seconds(2) }).pipe(
  Layer.provide([BunServices.layer, NoInstalledAdapters]),
)
const run = <A, E>(effect: Effect.Effect<A, E, AgentRuntime>, runtime = layer) =>
  Effect.runPromiseExit(effect.pipe(Effect.provide(runtime)))

/** A short limit, for a test that waits until the limit passes. */
const shortLimit = makeAgentRuntimeAcp({ timeout: Duration.millis(200) }).pipe(
  Layer.provide([BunServices.layer, NoInstalledAdapters]),
)

/** The fake adapter is not a preset: it gets the model tiers of Claude Code. */
const withClaudeTiers = makeAgentRuntimeAcp({
  timeout: Duration.seconds(2),
  modelTiersOf: () => AGENT_PRESETS.claude?.modelTiers,
}).pipe(Layer.provide([BunServices.layer, NoInstalledAdapters]))

/** Opens a session with `model`, then asks the fake which model and effort run. */
const openWithModel = (mode: string, model: SessionModelRequest) =>
  run(
    Effect.scoped(
      Effect.gen(function* () {
        const runtime = yield* AgentRuntime
        const recordedModels: Array<ModelInUse> = []
        const session = yield* runtime.open({
          launch: fake(mode),
          cwd: import.meta.dir,
          access: "read-only",
          recordUsage: (_usageSoFar, modelInUse) =>
            Effect.sync(() => recordedModels.push(modelInUse)),
          model,
        })
        const updates = yield* Stream.runCollect(session.prompt("model"))
        const said = Array.from(updates)
          .map((u) => (u._tag === "Message" ? u.text : ""))
          .join("")
        return {
          modelOffer: session.modelOffer,
          modelInUse: session.modelInUse,
          said,
          recordedModels,
        }
      }),
    ),
    withClaudeTiers,
  )

const failure = <A, E>(exit: Exit.Exit<A, E>) => {
  if (Exit.isSuccess(exit)) throw new Error("expected a failure")
  const e = exit.cause.reasons[0]
  if (e === undefined || e._tag !== "Fail")
    throw new Error(`expected a Fail: ${String(exit.cause)}`)
  return e.error as E & { _tag: string; reason?: string; install?: string; methods?: Array<string> }
}

const recordNoUsage = () => Effect.void

const promptOnce = (access: AgentAccess, text = "hello", options?: PromptOptions, mode = "ok") =>
  Effect.scoped(
    Effect.gen(function* () {
      const runtime = yield* AgentRuntime
      const session = yield* runtime.open({
        launch: fake(mode),
        cwd: import.meta.dir,
        access,
        recordUsage: recordNoUsage,
      })
      const updates = yield* Stream.runCollect(session.prompt(text, options))
      return Array.from(updates) as Array<AgentUpdate>
    }),
  )

// Each test starts its own fake adapter process, so the tests run at the same time.
describe.concurrent("AgentRuntimeAcp", () => {
  test("handshake: ACP 1 and the adapter's name and version", async () => {
    const exit = await run(Effect.flatMap(AgentRuntime, (r) => r.handshake(fake("ok"))))
    expect(exit).toEqual(
      Exit.succeed({ protocolVersion: 1, adapterName: "fake-acp", adapterVersion: "1.2.3" }),
    )
  })

  const planLimitsOf = (mode: string) =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* AgentRuntime
          const session = yield* runtime.open({
            launch: fake(mode),
            cwd: import.meta.dir,
            access: "read-only",
            recordUsage: recordNoUsage,
          })
          return yield* session.planLimits ?? Effect.succeed("the agent cannot tell")
        }),
      ),
    )

  test("plan limits: the agent's groups and limits, without the ones that are off", async () => {
    expect(await planLimitsOf("limits")).toEqual(
      Exit.succeed([
        {
          name: "Plan usage",
          status: "Available",
          limits: [
            {
              name: "5-hour limit",
              usedPercent: 42.5,
              resetsAt: DateTime.makeUnsafe("2030-01-01T18:00:00Z"),
              windowMinutes: 300,
              status: "WithinLimit",
            },
            { name: "Weekly limit", usedPercent: 86, status: "NearLimit" },
          ],
        },
      ]),
    )
  })

  test("plan limits: an agent without the ACP quota capability is not asked", async () => {
    expect(await planLimitsOf("ok")).toEqual(Exit.succeed("the agent cannot tell"))
  })

  test("handshake: another ACP version is a protocol error", async () => {
    const e = failure(await run(Effect.flatMap(AgentRuntime, (r) => r.handshake(fake("v2")))))
    expect(e._tag).toBe("AgentProtocolError")
    expect(e.reason).toContain("ACP 2")
  })

  test("a preset's adapter command names its npm package", () => {
    expect(installHint("claude-agent-acp")).toEqual({
      install: "npm i -g @agentclientprotocol/claude-agent-acp",
    })
    expect(installHint("my-agent")).toEqual({})
  })

  test("handshake: a command that is not on the PATH is a start error", async () => {
    const launch: AgentLaunch = { _tag: "Acp", command: "claude-agent-acp-not-here", args: [] }
    const e = failure(await run(Effect.flatMap(AgentRuntime, (r) => r.handshake(launch))))
    expect(e._tag).toBe("AgentStartError")
    expect(e.reason).toBe("claude-agent-acp-not-here is not on the PATH")
    expect(e.install).toBeUndefined()
  })

  test("handshake: an adapter that exits gives the end of its stderr", async () => {
    const e = failure(await run(Effect.flatMap(AgentRuntime, (r) => r.handshake(fake("crash")))))
    expect(e._tag).toBe("AgentStartError")
    expect(e.reason).toContain("fake-acp: not logged in")
  })

  test("handshake: no answer within the time limit", async () => {
    const e = failure(
      await run(
        Effect.flatMap(AgentRuntime, (r) => r.handshake(fake("silent"))),
        shortLimit,
      ),
    )
    expect(e._tag).toBe("AgentStartError")
    expect(e.reason).toContain("no answer to initialize")
  })

  test("handshake: a launch of another driver is a start error", async () => {
    const e = failure(
      await run(Effect.flatMap(AgentRuntime, (r) => r.handshake({ _tag: "CodexSdk" }))),
    )
    expect(e._tag).toBe("AgentStartError")
    expect(e.reason).toContain("CodexSdk")
  })

  test("prompt: workspace-write allows an edit once; the answer after the last tool", async () => {
    const exit = await run(promptOnce("workspace-write"))
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value).toEqual([
      { _tag: "Thought", text: "hmm" },
      { _tag: "Message", text: "echo: hello" },
      { _tag: "Plan", entries: ["step 1"] },
      { _tag: "ToolCall", id: "t1", kind: "edit", title: "Edit a.txt", status: "pending" },
      { _tag: "ToolCall", id: "t1", kind: "edit", title: "Edit a.txt", status: "completed" },
      { _tag: "Message", text: "done" },
      { _tag: "TurnEnded", stopReason: "end_turn", result: "done" },
    ])
  })

  /** Every usage that one session records: it opens, sends `text`, reads it with `read`, closes. */
  const usageRecordedFor = async (
    text: string,
    read: (
      updates: Stream.Stream<AgentUpdate, unknown>,
      firstUsageRecorded: Effect.Effect<void>,
    ) => Effect.Effect<unknown, unknown>,
  ) => {
    const recorded: Array<AgentUsage> = []
    const firstRecord = Deferred.makeUnsafe<void>()
    const exit = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* AgentRuntime
          const session = yield* runtime.open({
            launch: fake("ok"),
            cwd: import.meta.dir,
            access: "read-only",
            recordUsage: (usageSoFar) =>
              Effect.sync(() => recorded.push(usageSoFar)).pipe(
                Effect.andThen(Deferred.succeed(firstRecord, undefined)),
              ),
          })
          yield* read(session.prompt(text), Deferred.await(firstRecord))
        }),
      ),
    )
    if (Exit.isFailure(exit)) throw new Error(String(exit.cause))
    return recorded
  }

  test("usage: the agent's own running total and cost", async () => {
    const recorded = await usageRecordedFor("hello", (updates) => Stream.runDrain(updates))
    expect(recorded.at(-1)).toEqual({
      totalTokens: 1200,
      inputTokens: 1000,
      outputTokens: 200,
      cachedInputTokens: 600,
      cacheWriteTokens: 300,
      cost: { amount: 0.25, currency: "USD" },
    })
  })

  test("usage: an agent that gives no total and no cost has the sum of its calls", async () => {
    const recorded = await usageRecordedFor("usage", (updates) => Stream.runDrain(updates))
    expect(recorded.at(-1)).toEqual({
      totalTokens: 150,
      inputTokens: 135,
      outputTokens: 15,
      cacheWriteTokens: 60,
    })
  })

  test("usage: a turn that is stopped still records what it cost", async () => {
    const recorded = await usageRecordedFor("wait", (updates, firstUsageRecorded) =>
      Effect.raceFirst(Stream.runDrain(updates), firstUsageRecorded),
    )
    expect(recorded.at(-1)).toEqual({ totalTokens: 7, cost: { amount: 0.02, currency: "USD" } })
  })

  test("usage: an agent that reports nothing records a run with no usage", async () => {
    expect(await usageRecordedFor("env", (updates) => Stream.runDrain(updates))).toEqual([
      { totalTokens: 0 },
    ])
  })

  /** Opens a session, with `resume` if given, and asks the fake agent whether it is resumed. */
  const askWhetherResumed = async (mode: string, resume?: ResumableSession) => {
    const recorded: Array<AgentUsage> = []
    const exit = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* AgentRuntime
          const session = yield* runtime.open({
            launch: fake(mode),
            cwd: import.meta.dir,
            access: "read-only",
            recordUsage: (usageSoFar) => Effect.sync(() => recorded.push(usageSoFar)),
            ...(resume === undefined ? {} : { resume }),
          })
          const end = yield* Stream.runLast(session.prompt("resumed?"))
          return {
            conversation: session.conversation,
            end,
            resumableSession: yield* session.resumableSession ?? Effect.undefined,
          }
        }),
      ),
    )
    if (Exit.isFailure(exit)) throw new Error(String(exit.cause))
    const { end, ...rest } = exit.value
    const said = Option.isSome(end) && end.value._tag === "TurnEnded" ? end.value.result : undefined
    return { ...rest, said, usage: recorded.at(-1) }
  }
  const costOf = (amount: number) => ({ amount, currency: "USD" })

  test("resume: the agent goes on, and the run is saved without the usage of the runs before", async () => {
    const first = await askWhetherResumed("resumes")
    expect(first).toEqual({
      conversation: "New",
      said: "new",
      usage: { totalTokens: 100, cost: costOf(0.25) },
      resumableSession: {
        sessionId: "ses-1",
        runningTotal: { totalTokens: 100, cost: costOf(0.25) },
      },
    })
    const runningTotal = { totalTokens: 200, cost: costOf(0.5) }
    expect(await askWhetherResumed("resumes", { sessionId: "ses-1", runningTotal })).toEqual({
      conversation: "Resumed",
      said: "resumed",
      usage: { totalTokens: 100, cost: costOf(0.25) },
      resumableSession: {
        sessionId: "ses-1",
        runningTotal: { totalTokens: 300, cost: costOf(0.75) },
      },
    })
  })

  test("resume: an agent that lost the session, or cannot resume, starts a new one", async () => {
    const lostSession = { sessionId: "ses-0", runningTotal: { totalTokens: 200 } }
    const lost = await askWhetherResumed("resumes", lostSession)
    expect(lost).toMatchObject({ conversation: "New", said: "new", usage: { totalTokens: 100 } })
    const cannotResume = await askWhetherResumed("ok", lostSession)
    expect(cannotResume).toMatchObject({ conversation: "New", said: "new" })
    expect(cannotResume.resumableSession).toBeUndefined()
  })

  test("open: the given answerer decides each tool call, and gets what the agent asks", async () => {
    const asked: Array<RequestedToolCall> = []
    const exit = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* AgentRuntime
          const session = yield* runtime.open({
            launch: fake("ok"),
            cwd: import.meta.dir,
            access: "workspace-write",
            recordUsage: recordNoUsage,
            answerToolCall: (toolCall) =>
              Effect.sync(() => {
                asked.push(toolCall)
                return { _tag: "Denied" } as const
              }).pipe(Effect.delay("20 millis")),
          })
          return yield* Stream.runCollect(session.prompt("hello"))
        }),
      ),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(asked).toEqual([{ toolKind: "edit", title: "Edit a.txt", subject: "Edit a.txt" }])
    expect(exit.value).toContainEqual({
      _tag: "ToolCall",
      id: "t1",
      kind: "edit",
      title: "Edit a.txt",
      status: "failed",
    })
  })

  test("open: env is added to the agent process's environment", async () => {
    const exit = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* AgentRuntime
          const session = yield* runtime.open({
            launch: fake("ok"),
            cwd: import.meta.dir,
            access: "read-only",
            recordUsage: recordNoUsage,
            env: { AGENT_OS_TEST_ENV: "from-daemon" },
          })
          return yield* Stream.runCollect(session.prompt("env"))
        }),
      ),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value).toContainEqual({ _tag: "Message", text: "env: from-daemon" })
  })

  test("prompt: read-only denies an edit; the agent's tool call fails", async () => {
    const exit = await run(promptOnce("read-only"))
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.at(-3)).toMatchObject({ _tag: "ToolCall", status: "failed" })
  })

  const withReadOnlySession = makeAgentRuntimeAcp({
    timeout: Duration.seconds(2),
    readOnlySessionOf: () => ({ modeThatAsks: "default" }),
    sessionMetaOf: () => ({
      "read-only": { onlyTools: ["Read"] },
      "workspace-write": { withoutTools: ["Agent"] },
    }),
  }).pipe(Layer.provide([BunServices.layer, NoInstalledAdapters]))

  test("read-only: an agent that starts in a mode that does not ask is put in one that asks", async () => {
    const exit = await run(promptOnce("read-only", "hello", {}, "own-mode"), withReadOnlySession)
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.at(-3)).toMatchObject({ _tag: "ToolCall", status: "failed" })
  })

  test("read-only: an agent without a mode that asks does not start", async () => {
    const e = failure(
      await run(promptOnce("read-only", "hello", {}, "own-mode-only"), withReadOnlySession),
    )
    expect(e._tag).toBe("AgentProtocolError")
    expect(e.reason).toContain('has no mode "default"')
  })

  test("read-only: an agent that accepts the mode but does not change to it does not start", async () => {
    const e = failure(
      await run(promptOnce("read-only", "hello", {}, "own-mode-stays"), withReadOnlySession),
    )
    expect(e._tag).toBe("AgentProtocolError")
    expect(e.reason).toContain('did not change to the mode "default"')
  })

  test("each access: the session starts with the meta of its access", async () => {
    const metaSeenBy = async (access: AgentAccess) => {
      const exit = await run(
        promptOnce(access, "session meta", {}, "own-mode"),
        withReadOnlySession,
      )
      if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
      return exit.value.find((update) => update._tag === "Message")?.text
    }
    expect(await metaSeenBy("read-only")).toBe('{"onlyTools":["Read"]}')
    expect(await metaSeenBy("workspace-write")).toBe('{"withoutTools":["Agent"]}')
  })

  test("prompt: with an outputSchema the result is the JSON, without its code fence", async () => {
    const schema = { type: "object", properties: { ok: { type: "boolean" } } }
    const exit = await run(promptOnce("read-only", "check", { outputSchema: schema }))
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.at(-1)).toEqual({
      _tag: "TurnEnded",
      stopReason: "end_turn",
      result: '{"ok":true}',
    })
  })

  test("prompt: interrupting the stream sends session/cancel", async () => {
    const exit = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* AgentRuntime
          const session = yield* runtime.open({
            launch: fake("ok"),
            cwd: import.meta.dir,
            access: "read-only",
            recordUsage: recordNoUsage,
          })
          const first = yield* session
            .prompt("wait")
            .pipe(Stream.runCollect, Effect.timeoutOption(Duration.millis(300)))
          // The cancelled turn is over; the next turn works.
          const next = yield* Stream.runCollect(session.prompt("again"))
          return { first, last: Array.from(next).at(-1) }
        }),
      ),
    )
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.first._tag).toBe("None")
    expect(exit.value.last).toEqual({ _tag: "TurnEnded", stopReason: "end_turn", result: "done" })
  })

  test("open: auth_required is AgentAuthRequired with the agent's login methods", async () => {
    const e = failure(
      await run(
        Effect.scoped(
          Effect.flatMap(AgentRuntime, (r) =>
            r.open({
              launch: fake("auth"),
              cwd: import.meta.dir,
              access: "read-only",
              recordUsage: recordNoUsage,
            }),
          ),
        ),
      ),
    )
    expect(e._tag).toBe("AgentAuthRequired")
    expect(e.methods).toEqual(["fake-login"])
  })

  /** The error of one JSON turn, as refinement and planning run it. */
  const errorOfJsonTurn = async (mode: string) =>
    failure(
      await run(
        agentJsonTurn({
          launch: fake(mode),
          cwd: import.meta.dir,
          access: "read-only",
          recordUsage: recordNoUsage,
          model: { model: { _tag: "AgentsOwnChoice" }, effortLimit: { _tag: "NoLimit" } },
          prompt: "hello",
          schema: Schema.Struct({ reply: Schema.String }),
          what: "a reply",
        }),
      ),
    )

  test("a JSON turn: auth_required at the first prompt is AgentAuthRequired", async () => {
    const e = await errorOfJsonTurn("auth-at-prompt")
    expect(e._tag).toBe("AgentAuthRequired")
    expect(e.methods).toEqual(["fake-login"])
  })

  test("a JSON turn: a refused prompt at the usage limit says when it resets", async () => {
    const e = await errorOfJsonTurn("limit-at-prompt")
    expect(e).toMatchObject({
      _tag: "AgentUsageLimitReached",
      reason: "You've hit your weekly limit",
      resetsAt: DateTime.makeUnsafe("2026-12-31T10:00:00Z"),
    })
  })

  test("a JSON turn: an error of the agent keeps its cause", async () => {
    const e = await errorOfJsonTurn("error-at-prompt")
    expect(e._tag).toBe("AgentProtocolError")
    expect(e.reason).toBe("session/prompt: Internal error: the model is not available")
  })

  test("a JSON turn: an answer that breaks a rule is repaired in the same session", async () => {
    const checkedAnswers: Array<unknown> = []
    const exit = await run(
      agentJsonTurn({
        launch: fake("ok"),
        cwd: import.meta.dir,
        access: "read-only",
        recordUsage: recordNoUsage,
        model: { model: { _tag: "AgentsOwnChoice" }, effortLimit: { _tag: "NoLimit" } },
        prompt: "hello",
        schema: Schema.Struct({ ok: Schema.Boolean }),
        what: "an ok",
        checkAnswer: (answer) => {
          checkedAnswers.push(answer)
          return checkedAnswers.length === 1 ? Effect.fail({ reason: "try again" }) : Effect.void
        },
      }),
    )
    expect(exit).toEqual(Exit.succeed({ ok: true }))
    expect(checkedAnswers).toHaveLength(2)
  })

  /** A fake agent whose login is a file. `bad`: its sign-in ends with no login. */
  const withFakeLogin = async (
    mode: "sign-in-by-command" | "sign-in-by-agent",
    use: (agentWithLogin: AgentLaunch) => Promise<void>,
    ...bad: ReadonlyArray<"bad">
  ) => {
    const folder = await mkdtemp(join(tmpdir(), "agent-os-login-"))
    const args = [FAKE, mode, join(folder, "login"), ...bad]
    await use({ _tag: "Acp", command: process.execPath, args })
    await rm(folder, { recursive: true, force: true })
  }
  const signInStateOf = (launch: AgentLaunch) =>
    run(Effect.flatMap(AgentRuntime, (r) => r.signInState(launch)))
  const signIn = (launch: AgentLaunch, acpMethodId: string) =>
    run(Effect.flatMap(AgentRuntime, (r) => r.signIn({ launch, acpMethodId })))

  test("signIn: the agent's own command signs in, and signInState sees it", async () => {
    await withFakeLogin("sign-in-by-command", async (agent) => {
      expect(await signInStateOf(agent)).toEqual(Exit.succeed("SignedOut"))
      expect(Exit.isSuccess(await signIn(agent, "claude-ai-login"))).toBe(true)
      expect(await signInStateOf(agent)).toEqual(Exit.succeed("SignedIn"))
    })
  })

  test("signIn: the running agent signs in when its method is not a command", async () => {
    await withFakeLogin("sign-in-by-agent", async (agent) => {
      expect(Exit.isSuccess(await signIn(agent, "chat-gpt"))).toBe(true)
      expect(await signInStateOf(agent)).toEqual(Exit.succeed("SignedIn"))
    })
  })

  test("signIn: no such method, or an end without a login, is AgentSignInFailed", async () => {
    await withFakeLogin(
      "sign-in-by-command",
      async (agent) => {
        const noMethod = failure(await signIn(agent, "chat-gpt"))
        expect(noMethod._tag).toBe("AgentSignInFailed")
        expect(noMethod.reason).toContain("no browser sign-in")
        const noLogin = failure(await signIn(agent, "claude-ai-login"))
        expect(noLogin.reason).toBe("the sign-in ended without a login")
      },
      "bad",
    )
  })

  test("signInState: an agent with no auth/status cannot tell", async () => {
    expect(await signInStateOf(fake("ok"))).toEqual(Exit.succeed("CannotTell"))
  })

  describe("tools of Agent OS", () => {
    /** Refuses a call without `who`. */
    const greet: AgentTool = {
      name: "greet",
      description: "Says hello",
      inputSchema: { type: "object", properties: { who: { type: "string" } } },
      run: (input) =>
        Effect.succeed({
          _tag: "ToolGaveResult",
          text: `hello ${(input as { who: string }).who}`,
        }),
    }

    const sayInSessionWithTools = (mode: string, prompt: string, tools = [greet]) =>
      run(
        Effect.scoped(
          Effect.gen(function* () {
            const runtime = yield* AgentRuntime
            const session = yield* runtime.open({
              launch: fake(mode),
              cwd: import.meta.dir,
              access: "read-only",
              recordUsage: recordNoUsage,
              tools,
            })
            const updates = yield* Stream.runCollect(session.prompt(prompt))
            const said = Array.from(updates)
              .map((u) => (u._tag === "Message" ? u.text : ""))
              .join("")
            return { toolSupport: session.toolSupport, said }
          }),
        ),
      )

    const answerTo = async (as: string, tools = [greet]) => {
      const exit = await sayInSessionWithTools("tools", `tool ${as}`, tools)
      if (Exit.isFailure(exit)) throw new Error(String(exit.cause))
      return JSON.parse(exit.value.said)
    }

    test("Claude Code: the agent lists the tools, gets leave, and calls one", async () => {
      const answer = await answerTo("claude")
      expect(answer.permission).toBe("once")
      expect(answer.listed.result.tools.map((t: { name: string }) => t.name)).toEqual(["greet"])
      expect(answer.called.result.content).toEqual([{ type: "text", text: "hello you" }])
    })

    test("Codex: a call of our server is allowed", async () => {
      expect((await answerTo("codex")).permission).toBe("once")
    })

    test.each(["claude-other-server", "codex-other-server", "similar-title", "claude-unlisted"])(
      "read-only still denies a call that is not surely ours: %s",
      async (as) => {
        expect((await answerTo(as)).permission).toBe("no")
      },
    )

    test("a tool that refuses, or dies, answers the agent with an error", async () => {
      const refuses = {
        ...greet,
        run: () => Effect.succeed({ _tag: "ToolRefused" as const, reason: "not today" }),
      }
      expect((await answerTo("claude", [refuses])).called.result).toMatchObject({
        isError: true,
        content: [{ type: "text", text: "not today" }],
      })
      const dies = { ...greet, run: () => Effect.die("broken") }
      expect((await answerTo("claude", [dies])).called.result.isError).toBe(true)
    })

    test("the session says if the agent can call the tools", async () => {
      expect(await sayInSessionWithTools("tools", "mcp servers")).toEqual(
        Exit.succeed({ toolSupport: "CanCallTools", said: "one" }),
      )
      expect(await sayInSessionWithTools("ok", "session meta")).toMatchObject(
        Exit.succeed({ toolSupport: "CannotCallTools" }),
      )
    })
  })

  describe("model and effort of a session", () => {
    test("auto: a light task gets the haiku model at low effort", async () => {
      const exit = await openWithModel("models", {
        model: { _tag: "Tier", tier: "light" },
        effortLimit: { _tag: "NoLimit" },
      })
      expect(Exit.isSuccess(exit)).toBe(true)
      if (!Exit.isSuccess(exit)) return
      expect(exit.value.said).toBe("model: haiku, effort: low")
      expect(exit.value.modelInUse).toEqual({ model: "haiku", effort: "low", tier: "light" })
      expect(exit.value.recordedModels.at(-1)).toEqual(exit.value.modelInUse)
      expect(exit.value.modelOffer?.models.map((m) => m.value)).toEqual([
        "default",
        "opus",
        "sonnet",
        "haiku",
      ])
      expect(exit.value.modelOffer?.efforts.map((e) => e.value)).toEqual(["low", "medium"])
    })

    test("auto: the best tier never goes above the effort limit", async () => {
      const exit = await openWithModel("models", {
        model: { _tag: "Tier", tier: "best" },
        effortLimit: { _tag: "UpTo", effort: "medium" },
      })
      expect(Exit.isSuccess(exit) && exit.value.said).toBe("model: opus, effort: medium")
    })

    test("the agent's own model keeps its model, and its effort comes down to the limit", async () => {
      const exit = await openWithModel("models", {
        model: { _tag: "AgentsOwnChoice" },
        effortLimit: { _tag: "UpTo", effort: "medium" },
      })
      expect(Exit.isSuccess(exit) && exit.value.said).toBe("model: default, effort: medium")
      expect(Exit.isSuccess(exit) && exit.value.recordedModels.at(-1)).toEqual({
        model: "claude-sonnet-5",
        effort: "medium",
      })
    })

    test("a model that the agent does not offer leaves its own model", async () => {
      const exit = await openWithModel("models", {
        model: { _tag: "OneModel", model: "gpt-9" },
        effortLimit: { _tag: "NoLimit" },
      })
      expect(Exit.isSuccess(exit) && exit.value.said).toBe("model: default, effort: high")
    })

    test("an effort that the agent refuses fails the session", async () => {
      const e = failure(
        await openWithModel("models-refuses-effort", {
          model: { _tag: "AgentsOwnChoice" },
          effortLimit: { _tag: "UpTo", effort: "low" },
        }),
      )
      expect(e._tag).toBe("AgentProtocolError")
      expect(e.reason).toContain("session/set_config_option")
    })

    test("an agent with no model option runs as it is", async () => {
      const exit = await openWithModel("ok", {
        model: { _tag: "Tier", tier: "best" },
        effortLimit: { _tag: "UpTo", effort: "low" },
      })
      expect(Exit.isSuccess(exit)).toBe(true)
      if (!Exit.isSuccess(exit)) return
      expect(exit.value.modelInUse).toEqual({})
      expect(exit.value.modelOffer).toEqual({ models: [], efforts: [] })
    })
  })
})
