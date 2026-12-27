import { describe, expect, test } from "bun:test"
import { attemptTokenLimitIsReached } from "./Spending.ts"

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
