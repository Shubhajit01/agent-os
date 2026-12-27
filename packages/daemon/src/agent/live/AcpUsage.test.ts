import { describe, expect, test } from "bun:test"
import type { SessionUpdate } from "@agentclientprotocol/sdk/unstable"
import { modelThatUsedMostTokens, NOTHING_REPORTED, withUsageOfUpdate } from "./AcpUsage.ts"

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
