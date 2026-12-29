import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import { type AgentRun, attemptTokenLimitIsReached, spendingByAttempt } from "./Spending.ts"

describe("attemptTokenLimitIsReached", () => {
  test("tokens that are not from the cache count; at the limit it is reached", () => {
    expect(attemptTokenLimitIsReached(1000, { totalTokens: 1000 })).toBe(true)
    expect(attemptTokenLimitIsReached(1000, { totalTokens: 999 })).toBe(false)
  })

  test("what the agent read from its cache does not count", () => {
    expect(attemptTokenLimitIsReached(1000, { totalTokens: 5000, cachedInputTokens: 4500 })).toBe(
      false,
    )
  })

  test("no limit is never reached", () => {
    expect(attemptTokenLimitIsReached("noLimit", { totalTokens: 1e9 })).toBe(false)
  })
})

describe("spendingByAttempt", () => {
  const runOfFirstAttempt = (startedAt: string, model: string) =>
    ({
      startedAt: DateTime.makeUnsafe(startedAt),
      work: { _tag: "TaskAttempt", attempt: 1 },
      usage: { totalTokens: 10 },
      modelInUse: { model },
    }) as AgentRun

  test("an attempt shows the model of its newest run, in any order of the runs", () => {
    const [firstAttempt] = spendingByAttempt([
      runOfFirstAttempt("2026-01-02T00:00:00Z", "newer"),
      runOfFirstAttempt("2026-01-01T00:00:00Z", "older"),
    ])
    expect(firstAttempt?.modelInUse).toEqual({ model: "newer" })
  })
})
