import { describe, expect, test } from "bun:test"
import { reviewStatusLine } from "./Scheduler.ts"

describe("review status line", () => {
  test("each review state gives one line for people", () => {
    expect([
      reviewStatusLine(undefined),
      reviewStatusLine({ _tag: "CheckingPullRequests" }),
      reviewStatusLine({ _tag: "WaitingForForgeChanges", secondsToNextCheck: 30 }),
      reviewStatusLine({ _tag: "ForgeUnreachable", reason: "timeout", secondsToNextTry: 30 }),
      reviewStatusLine({ _tag: "Paused", reason: { _tag: "PausedByUser" } }),
      reviewStatusLine({
        _tag: "Paused",
        reason: {
          _tag: "StoppedByError",
          errorCode: "AgentAuthRequired",
          message: "command claude",
        },
      }),
    ]).toEqual([
      "Review: not started yet.",
      "Review: checks the PRs now.",
      "Review: waits for forge changes. Next check in 30 s or less.",
      "Review: the forge did not answer (timeout). Next try in 30 s or less.",
      "Review: paused: paused by the user.",
      "Review: paused: AgentAuthRequired: command claude.",
    ])
  })
})
