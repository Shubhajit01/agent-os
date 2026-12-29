import { describe, expect, test } from "bun:test"
import type { AgentModelOffer } from "@agent-os/domain"
import { effortLimitOfValue, effortLimitValue } from "@/lib/effort-limit-choices.ts"
import { effortLimitItems } from "./model-choice-words.ts"

const offer: AgentModelOffer = {
  models: [],
  efforts: [
    { value: "low", name: "Low" },
    { value: "high", name: "High" },
  ],
}

describe("effort limit words", () => {
  test("each saved limit gives a select value that gives the same limit back", () => {
    expect(effortLimitOfValue(effortLimitValue({ _tag: "UpTo", effort: "high" }))).toEqual({
      _tag: "UpTo",
      effort: "high",
    })
    expect(effortLimitOfValue(effortLimitValue({ _tag: "NoLimit" }))).toEqual({ _tag: "NoLimit" })
  })

  test("a saved effort that the agent no longer offers stays in the select", () => {
    expect(
      effortLimitItems({ offer, saved: { _tag: "UpTo", effort: "medium" } }).map(
        (item) => item.label,
      ),
    ).toEqual(["No limit", "Low", "High", "medium"])
  })
})
