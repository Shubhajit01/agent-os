import { describe, expect, test } from "bun:test"
import { type Agent, AgentId, AgentName, DEFAULT_AGENT_MODEL_SETTINGS } from "@agent-os/domain"
import { DateTime } from "effect"
import { presetsNotAdded } from "./agent-presets.ts"

const claude: Agent = {
  id: AgentId.make("agt_01JGQ5000000000000000000A1"),
  name: AgentName.make("claude"),
  launch: { _tag: "Acp", command: "claude-agent-acp", args: [] },
  addedAt: DateTime.makeUnsafe("2026-12-25T00:00:00Z"),
  isDefault: true,
  modelSettings: DEFAULT_AGENT_MODEL_SETTINGS,
}

describe("presetsNotAdded", () => {
  test("offers only the presets that are not added", () => {
    expect(presetsNotAdded([]).map(String)).toEqual(["claude", "codex"])
    expect(presetsNotAdded([claude]).map(String)).toEqual(["codex"])
  })
})
