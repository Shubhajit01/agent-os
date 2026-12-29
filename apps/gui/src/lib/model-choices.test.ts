import { describe, expect, test } from "bun:test"
import type { AgentModelChoice, AgentModelOffer } from "@agent-os/domain"
import { modelChoiceItems, modelChoiceOfValue, modelChoiceValue } from "./model-choices.ts"

const offer: AgentModelOffer = {
  models: [
    { value: "opus", name: "Opus" },
    { value: "sonnet", name: "Sonnet" },
  ],
  efforts: [],
}

describe("model choices", () => {
  test("each saved choice gives a select value that gives the same choice back", () => {
    const choices: ReadonlyArray<AgentModelChoice> = [
      { _tag: "Auto" },
      { _tag: "AgentsOwnChoice" },
      { _tag: "OneModel", model: "claude:opus" },
    ]
    for (const choice of choices)
      expect(modelChoiceOfValue(modelChoiceValue(choice))).toEqual(choice)
  })

  test("the model select has Auto, the agent's own choice, then the agent's models", () => {
    expect(
      modelChoiceItems({ agentName: "Claude Code", offer, saved: { _tag: "Auto" } }).map(
        (item) => item.label,
      ),
    ).toEqual(["Auto", "Same as in Claude Code", "Opus", "Sonnet"])
  })

  test("a saved model that the agent no longer offers stays in the select", () => {
    expect(
      modelChoiceItems({
        agentName: "Codex",
        offer: undefined,
        saved: { _tag: "OneModel", model: "gpt-mini" },
      }).map((item) => item.label),
    ).toEqual(["Auto", "Same as in Codex", "gpt-mini"])
  })
})
