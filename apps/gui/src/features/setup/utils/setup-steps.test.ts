import { describe, expect, test } from "bun:test"
import { setupStepStates } from "./setup-steps.ts"

describe("setupStepStates", () => {
  test("the first step with no result is the one to do now; later ones wait", () => {
    expect(
      setupStepStates({
        homeFolder: true,
        tools: true,
        forge: false,
        codingAgent: false,
        desktopAlerts: false,
      }),
    ).toEqual({
      homeFolder: "Done",
      tools: "Done",
      forge: "DoNow",
      codingAgent: "WaitsForEarlierStep",
      desktopAlerts: "WaitsForEarlierStep",
    })
  })

  test("a later step that is done stays done", () => {
    expect(
      setupStepStates({
        homeFolder: true,
        tools: false,
        forge: true,
        codingAgent: false,
        desktopAlerts: false,
      }),
    ).toEqual({
      homeFolder: "Done",
      tools: "DoNow",
      forge: "Done",
      codingAgent: "WaitsForEarlierStep",
      desktopAlerts: "WaitsForEarlierStep",
    })
  })

  test("after the coding agent, the desktop alerts are the step to do now", () => {
    expect(
      setupStepStates({
        homeFolder: true,
        tools: true,
        forge: true,
        codingAgent: true,
        desktopAlerts: false,
      }).desktopAlerts,
    ).toBe("DoNow")
  })
})
