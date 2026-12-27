import { expect, test } from "bun:test"
import { AgentName, type SpendingTotal } from "@agent-os/domain"
import { costsAreOnlyOf, withoutCosts } from "./shown-costs.ts"

const claude = AgentName.make("claude")
const codex = AgentName.make("codex")
const total: SpendingTotal = {
  runs: 3,
  runsWithoutCost: 1,
  tokens: 500,
  costs: [{ currency: "USD", amount: 2 }],
}

test("one cost of an agent with plan limits is enough to show no money", () => {
  const byAgent = [
    { agent: claude, total },
    { agent: codex, total: withoutCosts(total) },
  ]
  expect(costsAreOnlyOf(byAgent, new Set())).toBe(false)
  expect(costsAreOnlyOf(byAgent, new Set([codex]))).toBe(false)
  expect(costsAreOnlyOf(byAgent, new Set([claude]))).toBe(true)
  const bothGaveACost = [...byAgent, { agent: codex, total }]
  expect(costsAreOnlyOf(bothGaveACost, new Set([claude]))).toBe(false)
})

test("no cost at all is no money to show", () => {
  expect(costsAreOnlyOf([{ agent: codex, total: withoutCosts(total) }], new Set([codex]))).toBe(
    false,
  )
})

test("without costs, the tokens and the runs stay, and no run misses its cost", () => {
  expect(withoutCosts(total)).toEqual({ runs: 3, runsWithoutCost: 0, tokens: 500, costs: [] })
})
