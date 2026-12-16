import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import type { AgentLaunch, AgentUpdate } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Duration, Effect, Exit, Layer, Ref, Stream } from "effect"
import { AgentRuntime, type PermissionDecision, type PermissionRequest } from "../AgentRuntime.ts"
import { installHint, makeAgentRuntimeAcp } from "./AgentRuntimeAcp.ts"

const FAKE = join(import.meta.dir, "fixtures", "fake-acp-agent.ts")
const fake = (mode: string): AgentLaunch => ({ command: process.execPath, args: [FAKE, mode] })

const layer = makeAgentRuntimeAcp({ timeout: Duration.seconds(2) }).pipe(
  Layer.provide(BunServices.layer),
)
const run = <A, E>(effect: Effect.Effect<A, E, AgentRuntime>) =>
  Effect.runPromiseExit(effect.pipe(Effect.provide(layer)))

const failure = <A, E>(exit: Exit.Exit<A, E>) => {
  if (Exit.isSuccess(exit)) throw new Error("expected a failure")
  const e = exit.cause.reasons[0]
  if (e === undefined || e._tag !== "Fail")
    throw new Error(`expected a Fail: ${String(exit.cause)}`)
  return e.error as E & { _tag: string; reason?: string; install?: string; methods?: Array<string> }
}

const promptOnce = (decision: PermissionDecision, text = "hello") =>
  Effect.scoped(
    Effect.gen(function* () {
      const runtime = yield* AgentRuntime
      const asked = yield* Ref.make<ReadonlyArray<PermissionRequest>>([])
      const session = yield* runtime.open({
        launch: fake("ok"),
        cwd: import.meta.dir,
        permissions: (request) =>
          Ref.update(asked, (a) => [...a, request]).pipe(Effect.as(decision)),
      })
      const updates = yield* Stream.runCollect(session.prompt(text))
      return { updates: Array.from(updates) as Array<AgentUpdate>, asked: yield* Ref.get(asked) }
    }),
  )

describe("AgentRuntimeAcp", () => {
  test("handshake: ACP 1 and the adapter's name and version", async () => {
    const exit = await run(Effect.flatMap(AgentRuntime, (r) => r.handshake(fake("ok"))))
    expect(exit).toEqual(
      Exit.succeed({ protocolVersion: 1, adapterName: "fake-acp", adapterVersion: "1.2.3" }),
    )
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
    const launch = { command: "claude-agent-acp-not-here", args: [] }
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
    const e = failure(await run(Effect.flatMap(AgentRuntime, (r) => r.handshake(fake("silent")))))
    expect(e._tag).toBe("AgentStartError")
    expect(e.reason).toContain("no answer to initialize")
  })

  test("prompt: updates in order, the policy allows once, the turn ends", async () => {
    const exit = await run(promptOnce("allow"))
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.asked).toEqual([{ toolKind: "edit", title: "Edit a.txt" }])
    expect(exit.value.updates).toEqual([
      { _tag: "Thought", text: "hmm" },
      { _tag: "Message", text: "echo: hello" },
      { _tag: "Plan", entries: ["step 1"] },
      { _tag: "ToolCall", id: "t1", kind: "edit", title: "Edit a.txt", status: "pending" },
      { _tag: "ToolCall", id: "t1", kind: "edit", title: "Edit a.txt", status: "completed" },
      { _tag: "TurnEnded", stopReason: "end_turn" },
    ])
  })

  test("prompt: a denied tool call fails in the agent, never with an always option", async () => {
    const exit = await run(promptOnce("deny"))
    if (!Exit.isSuccess(exit)) throw new Error(String(exit.cause))
    expect(exit.value.updates.at(-2)).toMatchObject({ _tag: "ToolCall", status: "failed" })
  })

  test("prompt: interrupting the stream sends session/cancel", async () => {
    const exit = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* AgentRuntime
          const session = yield* runtime.open({
            launch: fake("ok"),
            cwd: import.meta.dir,
            permissions: () => Effect.succeed("deny"),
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
    expect(exit.value.last).toEqual({ _tag: "TurnEnded", stopReason: "end_turn" })
  })

  test("open: auth_required is AgentAuthRequired with the agent's login methods", async () => {
    const e = failure(
      await run(
        Effect.scoped(
          Effect.flatMap(AgentRuntime, (r) =>
            r.open({
              launch: fake("auth"),
              cwd: import.meta.dir,
              permissions: () => Effect.succeed("deny"),
            }),
          ),
        ),
      ),
    )
    expect(e._tag).toBe("AgentAuthRequired")
    expect(e.methods).toEqual(["fake-login"])
  })
})
