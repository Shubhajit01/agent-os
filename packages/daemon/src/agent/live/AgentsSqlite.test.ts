import { describe, expect, test } from "bun:test"
import {
  type AgentHandshake,
  type AgentLaunch,
  AgentName,
  DEFAULT_AGENT_MODEL_SETTINGS,
  type PlanLimits,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, Layer, Ref, Stream } from "effect"
import { Home } from "../../device/index.ts"
import { IdGeneratorLive } from "../../ids/index.ts"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { AgentRuntime } from "../AgentRuntime.ts"
import { Agents } from "../Agents.ts"
import { AgentStartError } from "../Errors.ts"
import { AgentsSqlite } from "./AgentsSqlite.ts"

const name = (n: string) => AgentName.make(n)

const PLAN_LIMITS: PlanLimits = [
  { status: "Available", limits: [{ name: "Weekly limit", usedPercent: 86, status: "NearLimit" }] },
]

/**
 * A fake runtime: records each handshake; a command named `broken` fails to start. An SDK
 * launch answers without an ACP version.
 */
const runtime = (calls: Ref.Ref<ReadonlyArray<AgentLaunch>>) =>
  Layer.succeed(AgentRuntime, {
    signInState: () => Effect.die("not used"),
    signIn: () => Effect.die("not used"),
    handshake: (launch) =>
      Ref.update(calls, (c) => [...c, launch]).pipe(
        Effect.andThen((): Effect.Effect<AgentHandshake, AgentStartError> => {
          if (launch._tag !== "Acp")
            return Effect.succeed({ adapterName: launch._tag, adapterVersion: "2.0.0" })
          if (launch.command === "broken")
            return Effect.fail(new AgentStartError({ command: "broken", reason: "exited" }))
          return Effect.succeed({
            protocolVersion: 1,
            adapterName: launch.command,
            adapterVersion: "1.0.0",
          })
        }),
      ),
    open: ({ cwd, launch }) =>
      Effect.succeed({
        sessionId: "ses-1",
        conversation: "New",
        prompt: () => Stream.die("not used"),
        modelOffer: {
          models: [{ value: "opus", name: `Opus, in ${cwd}` }],
          efforts: [{ value: "high", name: "High" }],
          currentModel: "opus",
        },
        ...(launch._tag === "Acp" && launch.command === "claude-agent-acp"
          ? { planLimits: Effect.succeed(PLAN_LIMITS) }
          : {}),
      }),
  })

const AgentOsHome = Layer.succeed(Home, {
  root: "/agent-os-home",
  socketPath: "/agent-os-home/daemon.sock",
  pidPath: "/agent-os-home/daemon.pid",
  logPath: "/agent-os-home/daemon.log",
})

const run = <A, E>(
  f: (agents: Agents["Service"], calls: Ref.Ref<ReadonlyArray<AgentLaunch>>) => Effect.Effect<A, E>,
) =>
  Effect.runPromiseExit(
    Effect.gen(function* () {
      const calls = yield* Ref.make<ReadonlyArray<AgentLaunch>>([])
      return yield* Effect.flatMap(Agents, (agents) => f(agents, calls)).pipe(
        Effect.provide(
          AgentsSqlite.pipe(
            Layer.provide(runtime(calls)),
            Layer.provide(IdGeneratorLive),
            Layer.provide(AgentOsHome),
            Layer.provide(makeStateDatabaseForTests()),
            Layer.provide(BunServices.layer),
          ),
        ),
      )
    }),
  )

const value = <A, E>(exit: Exit.Exit<A, E>) => {
  if (!Exit.isSuccess(exit)) throw new Error(JSON.stringify(exit.cause))
  return exit.value
}

const errorTag = <A, E>(exit: Exit.Exit<A, E>) => {
  if (Exit.isSuccess(exit)) throw new Error("expected a failure")
  const reason = exit.cause.reasons[0]
  return reason?._tag === "Fail" ? (reason.error as { _tag: string })._tag : String(exit.cause)
}

describe("AgentsSqlite", () => {
  test("add claude: the preset adapter, the handshake result, the first agent is default", async () => {
    const result = value(
      await run((agents, calls) =>
        Effect.gen(function* () {
          const added = yield* agents.add({ name: name("claude"), launch: undefined })
          return {
            added,
            calls: yield* Ref.get(calls),
            list: yield* agents.list,
            def: yield* agents.default,
          }
        }),
      ),
    )
    expect(result.calls).toEqual([{ _tag: "Acp", command: "claude-agent-acp", args: [] }])
    expect(result.added).toMatchObject({
      name: "claude",
      launch: { _tag: "Acp", command: "claude-agent-acp", args: [] },
      protocolVersion: 1,
      adapterName: "claude-agent-acp",
      adapterVersion: "1.0.0",
      isDefault: true,
    })
    expect(result.added.id).toStartWith("agt_")
    expect(result.list).toEqual([result.added])
    expect(result.def).toEqual(result.added)
  })

  test("a second agent is not default; its own command and args are kept", async () => {
    const second = value(
      await run((agents) =>
        Effect.gen(function* () {
          yield* agents.add({ name: name("claude"), launch: undefined })
          return yield* agents.add({
            name: name("mine"),
            launch: { _tag: "Acp", command: "my-acp", args: ["--x", "y z"] },
          })
        }),
      ),
    )
    expect(second).toMatchObject({
      name: "mine",
      launch: { _tag: "Acp", command: "my-acp", args: ["--x", "y z"] },
      isDefault: false,
    })
  })

  test("an SDK launch is kept as it is, with no ACP version", async () => {
    const result = value(
      await run((agents) =>
        Effect.gen(function* () {
          yield* agents.add({ name: name("cc"), launch: { _tag: "ClaudeAgentSdk" } })
          return yield* agents.get(name("cc"))
        }),
      ),
    )
    expect(result).toMatchObject({ launch: { _tag: "ClaudeAgentSdk" }, adapterVersion: "2.0.0" })
    expect(result.protocolVersion).toBeUndefined()
  })

  test("a taken name: AgentAlreadyExists, no handshake", async () => {
    const exit = await run((agents, calls) =>
      Effect.gen(function* () {
        yield* agents.add({ name: name("claude"), launch: undefined })
        const again = yield* Effect.exit(agents.add({ name: name("claude"), launch: undefined }))
        expect((yield* Ref.get(calls)).length).toBe(1)
        return yield* again
      }),
    )
    expect(errorTag(exit)).toBe("AgentAlreadyExists")
  })

  test("an unknown name without a command, and a failed handshake, write nothing", async () => {
    const result = value(
      await run((agents) =>
        Effect.gen(function* () {
          const unknown = yield* Effect.exit(
            agents.add({ name: name("constructor"), launch: undefined }),
          )
          const broken = yield* Effect.exit(
            agents.add({ name: name("x"), launch: { _tag: "Acp", command: "broken", args: [] } }),
          )
          return { unknown: errorTag(unknown), broken: errorTag(broken), list: yield* agents.list }
        }),
      ),
    )
    expect(result).toEqual({ unknown: "AgentStartError", broken: "AgentStartError", list: [] })
  })

  test("remove the default: the oldest agent left becomes default", async () => {
    const result = value(
      await run((agents) =>
        Effect.gen(function* () {
          yield* agents.add({ name: name("claude"), launch: undefined })
          yield* agents.add({ name: name("codex"), launch: undefined })
          yield* agents.add({
            name: name("mine"),
            launch: { _tag: "Acp", command: "my-acp", args: [] },
          })
          yield* agents.remove(name("claude"))
          const def = yield* agents.default
          yield* agents.remove(name("mine"))
          return { def: def.name, list: (yield* agents.list).map((a) => [a.name, a.isDefault]) }
        }),
      ),
    )
    expect(result).toEqual({ def: name("codex"), list: [[name("codex"), true]] })
  })

  test("a new agent keeps its own model; changed model settings are saved on its row", async () => {
    const wanted = {
      modelChoice: { _tag: "Auto" },
      effortLimit: { _tag: "UpTo", effort: "medium" },
    } as const
    const result = value(
      await run((agents) =>
        Effect.gen(function* () {
          const added = yield* agents.add({ name: name("claude"), launch: undefined })
          const changed = yield* agents.changeModelSettings(name("claude"), wanted)
          return { added, changed, read: yield* agents.get(name("claude")) }
        }),
      ),
    )
    expect(result.added.modelSettings).toEqual(DEFAULT_AGENT_MODEL_SETTINGS)
    expect(result.changed.modelSettings).toEqual(wanted)
    expect(result.read).toEqual(result.changed)
  })

  test("the model offer comes from a session in the Agent OS home folder", async () => {
    const offer = value(
      await run((agents) =>
        Effect.gen(function* () {
          yield* agents.add({ name: name("claude"), launch: undefined })
          return yield* agents.modelOffer(name("claude"))
        }),
      ),
    )
    expect(offer.models).toEqual([{ value: "opus", name: "Opus, in /agent-os-home" }])
    expect(offer.currentModel).toBe("opus")
  })

  test("plan limits: from the agent, and none when it cannot tell", async () => {
    const limits = value(
      await run((agents) =>
        Effect.gen(function* () {
          yield* agents.add({ name: name("claude"), launch: undefined })
          yield* agents.add({ name: name("codex"), launch: undefined })
          return [yield* agents.planLimits(name("claude")), yield* agents.planLimits(name("codex"))]
        }),
      ),
    )
    expect(limits).toEqual([PLAN_LIMITS, []])
  })

  test("the last model offer and plan limits are saved, and go with the agent", async () => {
    const facts = value(
      await run((agents) =>
        Effect.gen(function* () {
          yield* agents.add({ name: name("claude"), launch: undefined })
          const beforeAnAnswer = yield* agents.savedFacts(name("claude"))
          yield* agents.modelOffer(name("claude"))
          yield* agents.planLimits(name("claude"))
          const afterAnswers = yield* agents.savedFacts(name("claude"))
          yield* agents.remove(name("claude"))
          yield* agents.add({ name: name("claude"), launch: undefined })
          return {
            beforeAnAnswer,
            afterAnswers,
            addedAgain: yield* agents.savedFacts(name("claude")),
          }
        }),
      ),
    )
    expect(facts.beforeAnAnswer).toEqual({})
    expect(facts.afterAnswers.modelOffer?.offer.currentModel).toBe("opus")
    expect(facts.afterAnswers.planLimits?.limits).toEqual(PLAN_LIMITS)
    expect(facts.addedAgain).toEqual({})
  })

  test("model settings of an agent that does not exist: AgentNotFound", async () => {
    const exit = await run((agents) =>
      agents.changeModelSettings(name("nobody"), DEFAULT_AGENT_MODEL_SETTINGS),
    )
    expect(errorTag(exit)).toBe("AgentNotFound")
  })

  test("get, remove and default of nothing: AgentNotFound", async () => {
    const result = value(
      await run((agents) =>
        Effect.gen(function* () {
          return [
            errorTag(yield* Effect.exit(agents.get(name("claude")))),
            errorTag(yield* Effect.exit(agents.remove(name("claude")))),
            errorTag(yield* Effect.exit(agents.default)),
          ]
        }),
      ),
    )
    expect(result).toEqual(["AgentNotFound", "AgentNotFound", "AgentNotFound"])
  })
})
