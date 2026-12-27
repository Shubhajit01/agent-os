import { describe, expect, test } from "bun:test"
import { attemptSpendLimitIsReached } from "./Spending.ts"

const costing = (amount: number, currency: string) => ({
  totalTokens: 1,
  cost: { amount, currency },
})

describe("attemptSpendLimitIsReached", () => {
  test("a cost in dollars at or above the limit reaches it", () => {
    expect(attemptSpendLimitIsReached(5, costing(5, "USD"))).toBe(true)
    expect(attemptSpendLimitIsReached(5, costing(4.99, "USD"))).toBe(false)
  })

  test("no limit, no cost, or a cost in another unit never reaches it", () => {
    expect(attemptSpendLimitIsReached("noLimit", costing(1000, "USD"))).toBe(false)
    expect(attemptSpendLimitIsReached(5, { totalTokens: 1_000_000 })).toBe(false)
    expect(attemptSpendLimitIsReached(5, costing(1000, "credits"))).toBe(false)
  })
})
