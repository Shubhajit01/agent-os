import { expect, test } from "bun:test"
import type { SpendingTotal } from "@agent-os/domain"
import { TOKENS } from "@/lib/spending-amounts.ts"
import { CHART_PART_NAMES, spendingBarsOf } from "./spending-chart.ts"

const DOLLARS = { _tag: "Cost", currency: "USD" } as const

const claude = (amount: number): SpendingTotal => ({
  runs: 1,
  runsWithoutCost: 0,
  tokens: 100,
  costs: [{ currency: "USD", amount }],
})
const codex: SpendingTotal = { runs: 1, runsWithoutCost: 1, tokens: 700, costs: [] }

const saturday = {
  firstDay: "2026-12-26",
  total: claude(3),
  byWork: [
    { work: "RequirementChat", total: codex },
    { work: "TaskAttempt", total: claude(3) },
  ],
} as const

test("each part of a bar keeps its place; no work is zero, and no cost given is not", () => {
  expect(CHART_PART_NAMES).toEqual(["Tasks", "Planning", "Requirement chats", "Project chat"])
  expect(spendingBarsOf([saturday], "Last7Days", DOLLARS)).toEqual([
    { name: "Sat, Dec 26", label: "Dec 26", amounts: [3, 0, undefined, 0] },
  ])
  expect(spendingBarsOf([saturday], "Last7Days", TOKENS)[0]?.amounts).toEqual([100, 0, 700, 0])
})

test("a year has a bar for each month", () => {
  const december = { ...saturday, firstDay: "2026-12-01" }
  expect(spendingBarsOf([december], "Last12Months", DOLLARS)).toMatchObject([
    { name: "December 2026", label: "Dec" },
  ])
})
