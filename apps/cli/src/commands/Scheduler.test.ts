import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import { reviewStatusLine, schedulerStatusText } from "./Scheduler.ts"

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
          _tag: "PausedByError",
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

test("the status says when tasks start again after a usage limit", () => {
  const triesAgainAt = DateTime.makeUnsafe("2026-12-27T18:00:00Z")
  const status = { paused: false, parallel: 2, inFlight: [], usageLimitWait: { triesAgainAt } }
  expect(schedulerStatusText(status, [])).toContain(
    "The agent reached its usage limit: tasks start again at 2026-12-27T18:00:00.000Z.",
  )
})

test("a paused project does not say that tasks start again after a usage limit", () => {
  const triesAgainAt = DateTime.makeUnsafe("2026-12-27T18:00:00Z")
  const status = { paused: true, parallel: 2, inFlight: [], usageLimitWait: { triesAgainAt } }
  expect(schedulerStatusText(status, [])).not.toContain("tasks start again")
})
