import { describe, expect, test } from "bun:test"
import type { AgentModelChoice, AgentModelOffer } from "@agent-os/domain"
import { effortLimitValue } from "@/lib/effort-limit-choices.ts"
import {
  effortLimitItems,
  effortLimitOfValue,
  modelChoiceItems,
  modelChoiceOfValue,
  modelChoiceValue,
} from "./model-choice-words.ts"

const offer: AgentModelOffer = {
  models: [
    { value: "opus", name: "Opus" },
    { value: "sonnet", name: "Sonnet" },
  ],
  efforts: [
    { value: "low", name: "Low" },
    { value: "high", name: "High" },
  ],
}

describe("model choice words", () => {
  test("each saved choice gives a select value that gives the same choice back", () => {
    const choices: ReadonlyArray<AgentModelChoice> = [
      { _tag: "Auto" },
      { _tag: "AgentsOwnChoice" },
      { _tag: "OneModel", model: "claude:opus" },
    ]
    for (const choice of choices)
      expect(modelChoiceOfValue(modelChoiceValue(choice))).toEqual(choice)
    expect(effortLimitOfValue(effortLimitValue({ _tag: "UpTo", effort: "high" }))).toEqual({
      _tag: "UpTo",
      effort: "high",
    })
    expect(effortLimitOfValue(effortLimitValue({ _tag: "NoLimit" }))).toEqual({ _tag: "NoLimit" })
  })

  test("the model select has Auto, the agent's own choice, then the agent's models", () => {
    expect(
      modelChoiceItems({ agentName: "Claude Code", offer, saved: { _tag: "Auto" } }).map(
        (item) => item.label,
      ),
    ).toEqual(["Auto", "Same as in Claude Code", "Opus", "Sonnet"])
  })

  test("a saved model or effort that the agent no longer offers stays in the select", () => {
    expect(
      modelChoiceItems({
        agentName: "Codex",
        offer: undefined,
        saved: { _tag: "OneModel", model: "gpt-mini" },
      }).map((item) => item.label),
    ).toEqual(["Auto", "Same as in Codex", "gpt-mini"])
    expect(
      effortLimitItems({ offer, saved: { _tag: "UpTo", effort: "medium" } }).map(
        (item) => item.label,
      ),
    ).toEqual(["No limit", "Low", "High", "medium"])
  })
})
