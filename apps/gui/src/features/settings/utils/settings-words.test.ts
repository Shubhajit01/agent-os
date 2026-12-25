import { describe, expect, test } from "bun:test"
import type { Agent } from "@agent-os/domain"
import { DateTime } from "effect"
import { agentDetail, presetsNotAdded, startedAgo } from "./settings-words.ts"

const claude = {
  name: "claude",
  launch: { _tag: "Acp", command: "claude-agent-acp", args: [] },
  isDefault: true,
} as unknown as Agent

describe("settings words", () => {
  test("startedAgo counts minutes, then hours, then days", () => {
    const now = new Date("2026-12-25T12:00:00Z")
    const at = (iso: string) => DateTime.makeUnsafe(iso)
    expect(startedAgo(at("2026-12-25T11:59:40Z"), now)).toBe("started just now")
    expect(startedAgo(at("2026-12-25T11:55:00Z"), now)).toBe("started 5 min ago")
    expect(startedAgo(at("2026-12-25T10:00:00Z"), now)).toBe("started 2 h ago")
    expect(startedAgo(at("2026-12-20T12:00:00Z"), now)).toBe("started 5 days ago")
  })

  test("the default agent says so; only presets not added are offered", () => {
    expect(agentDetail(claude)).toBe("claude-agent-acp · default")
    expect(presetsNotAdded([claude]).map(String)).toEqual(["codex"])
  })
})
