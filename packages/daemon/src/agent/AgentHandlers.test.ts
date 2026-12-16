import { describe, expect, test } from "bun:test"
import { type Agent, type AgentId, AgentName } from "@agent-os/domain"
import { AgentRpcs } from "@agent-os/protocol"
import { DateTime, Effect, Layer } from "effect"
import { type RpcClient, RpcTest } from "effect/rpc"
import { AgentHandlersLive } from "./AgentHandlers.ts"
import { Agents } from "./Agents.ts"
import { AgentAlreadyExists, AgentNotFound, AgentStartError } from "./Errors.ts"

const claude: Agent = {
  id: `agt_01JF${"0".repeat(21)}1` as AgentId,
  name: AgentName.make("claude"),
  launch: { _tag: "Acp", command: "claude-agent-acp", args: [] },
  protocolVersion: 1,
  adapterVersion: "0.118.0",
  addedAt: DateTime.makeUnsafe("2026-12-16T10:00:00Z"),
  isDefault: true,
}

/** The handlers over a fake `Agents` that holds `claude`. */
const withClient = <A, E>(f: (c: RpcClient.FromGroup<typeof AgentRpcs>) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* f(yield* RpcTest.makeClient(AgentRpcs))
    }).pipe(
      Effect.scoped,
      Effect.provide(
        AgentHandlersLive.pipe(
          Layer.provide(
            Layer.succeed(Agents, {
              add: ({ name, launch }) =>
                name === "claude"
                  ? Effect.fail(new AgentAlreadyExists({ agent: name }))
                  : launch === undefined
                    ? Effect.fail(
                        new AgentStartError({
                          command: "codex-acp",
                          reason: "codex-acp is not on the PATH",
                          install: "npm i -g @agentclientprotocol/codex-acp",
                        }),
                      )
                    : Effect.succeed({ ...claude, name, ...launch, isDefault: false }),
              list: Effect.succeed([claude]),
              get: () => Effect.succeed(claude),
              default: Effect.succeed(claude),
              remove: (name) =>
                name === "claude" ? Effect.void : Effect.fail(new AgentNotFound({ agent: name })),
            }),
          ),
        ),
      ),
    ),
  )

const apiError = <A, E>(effect: Effect.Effect<A, E>) =>
  effect.pipe(
    Effect.flip,
    Effect.map((e) => {
      const { code, message } = e as { code: string; message: string }
      return { code, message }
    }),
  )

describe("AgentHandlersLive", () => {
  test("agent.add and agent.list send the Agent rows", async () => {
    const [added, list] = await withClient((c) =>
      Effect.all([
        c["agent.add"]({
          name: AgentName.make("mine"),
          launch: { command: "my-acp", args: ["-v"] },
        }),
        c["agent.list"](),
      ]),
    )
    expect(added).toMatchObject({ name: "mine", command: "my-acp", args: ["-v"], isDefault: false })
    expect(list).toEqual([claude])
  })

  test("errors are ApiError with code = tag; a preset's start error names the install command", async () => {
    const [taken, start, missing] = await withClient((c) =>
      Effect.all([
        apiError(c["agent.add"]({ name: AgentName.make("claude") })),
        apiError(c["agent.add"]({ name: AgentName.make("codex") })),
        apiError(c["agent.remove"]({ name: AgentName.make("nope") })),
      ]),
    )
    expect(taken).toMatchObject({ code: "AgentAlreadyExists", message: "agent claude" })
    expect(start).toMatchObject({
      code: "AgentStartError",
      message: "codex-acp is not on the PATH\nInstall it: npm i -g @agentclientprotocol/codex-acp",
    })
    expect(missing).toMatchObject({ code: "AgentNotFound", message: "agent nope" })
  })

  test("agent.remove of a known agent succeeds", async () => {
    expect(
      await withClient((c) => c["agent.remove"]({ name: AgentName.make("claude") })),
    ).toBeUndefined()
  })
})
