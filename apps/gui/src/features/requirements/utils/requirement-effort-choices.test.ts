import { describe, expect, test } from "bun:test"
import type { AgentModelOffer } from "@agent-os/domain"
import { effortLimitOfValue } from "@/lib/effort-limit-choices.ts"
import { requirementEffortItems, requirementEffortValue } from "./requirement-effort-choices.ts"

const offer: AgentModelOffer = {
  models: [],
  efforts: [
    { value: "low", name: "Low" },
    { value: "medium", name: "Medium" },
    { value: "high", name: "High" },
  ],
}

describe("requirementEffortItems", () => {
  test("the agent's limit with its name first, then the offered efforts, then no limit", () => {
    expect(
      requirementEffortItems({
        agentLimit: { _tag: "UpTo", effort: "medium" },
        offer,
        saved: undefined,
      }).map((item) => item.label),
    ).toEqual([
      "Effort as in Settings (Medium)",
      "Low effort",
      "Medium effort",
      "High effort",
      "No effort limit",
    ])
  })

  test("when the agent cannot be asked for its efforts, the saved effort still shows", () => {
    expect(
      requirementEffortItems({
        agentLimit: { _tag: "NoLimit" },
        offer: undefined,
        saved: { _tag: "UpTo", effort: "high" },
      }).map((item) => item.label),
    ).toEqual(["Effort as in Settings (No limit)", "high effort", "No effort limit"])
  })
})

describe("requirementEffortValue and effortLimitOfValue", () => {
  test("each limit comes back from its value; the agent's limit is no limit of its own", () => {
    for (const limit of [
      undefined,
      { _tag: "NoLimit" } as const,
      { _tag: "UpTo", effort: "high" } as const,
    ]) {
      expect(effortLimitOfValue(requirementEffortValue(limit))).toEqual(limit)
    }
  })
})
