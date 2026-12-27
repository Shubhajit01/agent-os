import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { AGENT_PRESETS, Agent, AgentLaunch, AgentName, AgentUpdate } from "./index.ts"

describe("agent schemas", () => {
  test("agent names: lower case, digits and -, 1 to 32 characters", () => {
    const isName = Schema.is(AgentName)
    expect(["claude", "codex", "my-agent-2"].every(isName)).toBe(true)
    expect(["", "Claude", "2x", "a b", "-x", "a".repeat(33)].some(isName)).toBe(false)
  })

  test("every preset name is an AgentName and every preset launch is valid", () => {
    for (const [name, preset] of Object.entries(AGENT_PRESETS)) {
      expect(Schema.is(AgentName)(name)).toBe(true)
      expect(Schema.is(AgentLaunch)(preset.launch)).toBe(true)
    }
  })

  test("an agent row decodes and encodes back to the same JSON", () => {
    const row = {
      id: "agt_01JDQ8X7K3M9ABCDEFGHJKMNPQ",
      name: "claude",
      launch: { _tag: "Acp", command: "claude-agent-acp", args: [] },
      protocolVersion: 1,
      adapterName: "claude-agent-acp",
      adapterVersion: "0.118.0",
      addedAt: "2026-12-16T10:00:00.000Z",
      isDefault: true,
      modelSettings: {
        modelChoice: { _tag: "Auto" },
        effortLimit: { _tag: "UpTo", effort: "medium" },
      },
    }
    const decoded = Schema.decodeUnknownSync(Agent)(row)
    expect(Schema.encodeSync(Agent)(decoded)).toEqual(row as never)
  })

  test("an agent update is one of the tagged cases", () => {
    const decode = Schema.decodeUnknownSync(AgentUpdate)
    expect(decode({ _tag: "TurnEnded", stopReason: "end_turn" })._tag).toBe("TurnEnded")
    expect(() => decode({ _tag: "TurnEnded", stopReason: "error" })).toThrow()
    expect(() => decode({ _tag: "Unknown" })).toThrow()
  })
})
