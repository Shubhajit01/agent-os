import { describe, expect, test } from "bun:test"
import { setupStepStates } from "./setup-steps.ts"

describe("setupStepStates", () => {
  test("the first step with no result is the one to do now; later ones wait", () => {
    expect(
      setupStepStates({ homeFolder: true, tools: true, forge: false, codingAgent: false }),
    ).toEqual({
      homeFolder: "Done",
      tools: "Done",
      forge: "DoNow",
      codingAgent: "WaitsForEarlierStep",
    })
  })

  test("a later step that is done stays done", () => {
    expect(
      setupStepStates({ homeFolder: true, tools: false, forge: true, codingAgent: false }),
    ).toEqual({
      homeFolder: "Done",
      tools: "DoNow",
      forge: "Done",
      codingAgent: "WaitsForEarlierStep",
    })
  })
})
