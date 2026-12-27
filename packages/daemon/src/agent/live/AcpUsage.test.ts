import { describe, expect, test } from "bun:test"
import type { SessionUpdate } from "@agentclientprotocol/sdk/unstable"
import {
  modelThatUsedMostTokens,
  NOTHING_REPORTED,
  nothingReportedSinceResume,
  usageSoFar,
  withUsageOfUpdate,
} from "./AcpUsage.ts"

const callOf = (totalTokens: number, model?: string): SessionUpdate => ({
  sessionUpdate: "token_usage",
  usage: { totalTokens },
  ...(model === undefined ? {} : { model }),
})

const modelAfter = (...updates: ReadonlyArray<SessionUpdate>) =>
  modelThatUsedMostTokens(updates.reduce(withUsageOfUpdate, NOTHING_REPORTED))

describe("modelThatUsedMostTokens", () => {
  test("an agent that names no model gives none", () => {
    expect(modelAfter(callOf(10))).toBeUndefined()
  })

  test("the tokens of all calls of a model count together", () => {
    expect(modelAfter(callOf(6, "sonnet"), callOf(9, "haiku"), callOf(6, "sonnet"))).toBe("sonnet")
  })

  test("the agent's own split wins, because it also has the subagents", () => {
    const total: SessionUpdate = {
      sessionUpdate: "usage_update",
      used: 1,
      size: 10,
      cumulativeUsage: {
        totalTokens: 100,
        models: [
          { model: "opus", usage: { totalTokens: 20 } },
          { model: "haiku", usage: { totalTokens: 80 } },
        ],
      },
    }
    expect(modelAfter(callOf(20, "opus"), total)).toBe("haiku")
    expect(modelAfter(callOf(20, "opus"), total, callOf(1000, "sonnet"))).toBe("sonnet")
  })
})

describe("usageSoFar of a resumed session", () => {
  const runningTotal = (totalTokens: number, amount: number): SessionUpdate => ({
    sessionUpdate: "usage_update",
    used: 1,
    size: 10,
    cost: { amount, currency: "USD" },
    cumulativeUsage: { totalTokens },
  })
  const earlierRuns = { totalTokens: 100, cost: { amount: 1, currency: "USD" } }
  const usageAfter = (...updates: ReadonlyArray<SessionUpdate>) =>
    usageSoFar(updates.reduce(withUsageOfUpdate, nothingReportedSinceResume(earlierRuns)))

  test("the agent goes on from the saved total: the earlier runs do not count again", () => {
    expect(usageAfter(callOf(300), runningTotal(410, 5))).toEqual({
      totalTokens: 310,
      cost: { amount: 4, currency: "USD" },
    })
  })

  test("the agent saved no total and starts from zero: all of it counts", () => {
    expect(usageAfter(callOf(300), runningTotal(310, 4))).toEqual({
      totalTokens: 310,
      cost: { amount: 4, currency: "USD" },
    })
  })

  test("calls after the last running total count, also when they are many", () => {
    expect(usageAfter(callOf(10), runningTotal(110, 1.5), callOf(500))).toEqual({
      totalTokens: 510,
      cost: { amount: 0.5, currency: "USD" },
    })
  })
})
