import { expect, test } from "bun:test"
import { AgentName, type SpendingOverview, type SpendingTotal } from "@agent-os/domain"
import { costsAreOnlyOf, withTotalsInTokens } from "./shown-costs.ts"

const claude = AgentName.make("claude")
const codex = AgentName.make("codex")
const total: SpendingTotal = {
  runs: 3,
  runsWithoutCost: 1,
  tokens: 500,
  costs: [{ currency: "USD", amount: 2 }],
}

const inTokens: SpendingTotal = { runs: 3, runsWithoutCost: 0, tokens: 500, costs: [] }

test("one cost of an agent with plan limits is enough to show no money", () => {
  const byAgent = [
    { agent: claude, total },
    { agent: codex, total: inTokens },
  ]
  expect(costsAreOnlyOf(byAgent, new Set())).toBe(false)
  expect(costsAreOnlyOf(byAgent, new Set([codex]))).toBe(false)
  expect(costsAreOnlyOf(byAgent, new Set([claude]))).toBe(true)
  const bothGaveACost = [...byAgent, { agent: codex, total }]
  expect(costsAreOnlyOf(bothGaveACost, new Set([claude]))).toBe(false)
})

test("no cost at all is no money to show", () => {
  expect(costsAreOnlyOf([{ agent: codex, total: inTokens }], new Set([codex]))).toBe(false)
})

test("in tokens, the runs stay, and no run misses its cost", () => {
  const overview: SpendingOverview = {
    total,
    failedAttempts: total,
    mergedTasks: 1,
    intervals: [],
    byWork: [],
    byAgent: [],
    byProject: [],
    byRequirement: [],
  }
  expect(withTotalsInTokens(overview)).toEqual({
    ...overview,
    total: inTokens,
    failedAttempts: inTokens,
  })
})
