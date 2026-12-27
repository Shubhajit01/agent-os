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
  test("the offered efforts by their names, then no limit", () => {
    expect(
      requirementEffortItems({
        agentLimit: { _tag: "UpTo", effort: "medium" },
        offer,
        saved: undefined,
      }).map((item) => item.label),
    ).toEqual(["Low", "Medium", "High", "No limit"])
  })

  test("when the agent cannot be asked for its efforts, its limit and the saved effort still show", () => {
    expect(
      requirementEffortItems({
        agentLimit: { _tag: "UpTo", effort: "medium" },
        offer: undefined,
        saved: { _tag: "UpTo", effort: "high" },
      }).map((item) => item.label),
    ).toEqual(["medium", "high", "No limit"])
  })
})

describe("requirementEffortValue", () => {
  test("the select shows the requirement's own limit, else the agent's limit", () => {
    const agentLimit = { _tag: "UpTo", effort: "medium" } as const
    expect(effortLimitOfValue(requirementEffortValue({ agentLimit, saved: undefined }))).toEqual(
      agentLimit,
    )
    expect(
      effortLimitOfValue(requirementEffortValue({ agentLimit, saved: { _tag: "NoLimit" } })),
    ).toEqual({ _tag: "NoLimit" })
  })
})
