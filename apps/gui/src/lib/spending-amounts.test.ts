import { describe, expect, test } from "bun:test"
import type { SpendingTotal } from "@agent-os/domain"
import {
  amountInWords,
  amountOf,
  averageSpending,
  axisAmountInWords,
  costInWords,
  costsInWords,
  measuresOf,
  nothingIsSpent,
  partsOfRequirementSpending,
  partsOfTaskSpending,
  spendingNoteInWords,
  spentInWords,
  TOKENS,
} from "./spending-amounts.ts"

const DOLLARS = { _tag: "Cost", currency: "USD" } as const

const onlyCodex: SpendingTotal = { runs: 2, runsWithoutCost: 2, tokens: 1200, costs: [] }
const claudeAndCodex: SpendingTotal = {
  runs: 3,
  runsWithoutCost: 2,
  tokens: 5000,
  costs: [{ currency: "USD", amount: 1.5 }],
}

test("an agent that gives no cost has no amount in dollars, not zero dollars", () => {
  expect(amountOf(onlyCodex, DOLLARS)).toBeUndefined()
  expect(amountOf(onlyCodex, TOKENS)).toBe(1200)
  expect(amountOf(claudeAndCodex, DOLLARS)).toBe(1.5)
})

test("the user can read a total in each of its currencies, and in tokens", () => {
  expect(measuresOf(claudeAndCodex)).toEqual([DOLLARS, TOKENS])
  expect(measuresOf(onlyCodex)).toEqual([TOKENS])
})

test("the average has the money of each currency and whole tokens", () => {
  expect(averageSpending(claudeAndCodex, 3)).toMatchObject({
    tokens: 1667,
    costs: [{ currency: "USD", amount: 0.5 }],
  })
})

describe("amounts in words", () => {
  test("money of a currency", () => {
    expect(costInWords(1234.5, "USD")).toBe("$1,234.50")
    expect(costInWords(2, "EUR")).toBe("€2.00")
    expect(costInWords(0, "USD")).toBe("$0.00")
  })

  test("a cost below one cent does not look like zero", () => {
    expect(costInWords(0.0042, "USD")).toBe("<$0.01")
    expect(costInWords(0.0042, "credits")).toBe("<0.01 credits")
  })

  test("a cost that no agent gave is not zero", () => {
    expect(amountInWords(amountOf(onlyCodex, DOLLARS), DOLLARS)).toBe("No cost given")
  })

  test("a unit that is no currency stays as the agent names it", () => {
    expect(costInWords(12.5, "credits")).toBe("12.5 credits")
  })

  test("tokens are short", () => {
    expect(amountInWords(950, TOKENS)).toBe("950 tokens")
    expect(amountInWords(3_140_000, TOKENS)).toBe("3.1M tokens")
  })

  test("the numbers beside a chart have the same decimals", () => {
    expect([0, 0.5, 1].map((amount) => axisAmountInWords(amount, 0.5, DOLLARS))).toEqual([
      "$0.00",
      "$0.50",
      "$1.00",
    ])
    expect([0.025, 0.05, 0.075].map((amount) => axisAmountInWords(amount, 0.025, DOLLARS))).toEqual(
      ["$0.025", "$0.050", "$0.075"],
    )
    expect(axisAmountInWords(20, 10, DOLLARS)).toBe("$20")
    expect(axisAmountInWords(0.002, 0.002, DOLLARS)).toBe("$0.002")
    expect(axisAmountInWords(20_000, 10_000, TOKENS)).toBe("20K")
  })
})

describe("the amount beside a requirement or a task", () => {
  test("is the cost, and its details say what the cost leaves out", () => {
    expect(spentInWords(claudeAndCodex)).toBe("$1.50")
    expect(spendingNoteInWords(claudeAndCodex)).toBe(
      "The agent's own estimate at API prices. With a subscription, this is not what you pay. 2 of 3 agent runs gave no cost.",
    )
  })

  test("is in tokens when no agent gave a cost", () => {
    expect(spentInWords(onlyCodex)).toBe("1.2K tokens")
    expect(costsInWords(onlyCodex)).toBe("No cost given")
    expect(spendingNoteInWords(onlyCodex)).toBe("The agent gave no cost.")
  })

  test("never adds two currencies", () => {
    const twoCurrencies = {
      ...claudeAndCodex,
      costs: [...claudeAndCodex.costs, { currency: "credits", amount: 5 }],
    }
    expect(spentInWords(twoCurrencies)).toBe("$1.50 + 5 credits")
  })

  test("an agent that stopped at once spent nothing", () => {
    expect(nothingIsSpent({ runs: 1, runsWithoutCost: 1, tokens: 0, costs: [] })).toBe(true)
    expect(nothingIsSpent(onlyCodex)).toBe(false)
  })
})

describe("the parts of an amount", () => {
  test("a requirement's: chat, plans, then tasks, only the kinds that ran", () => {
    const parts = partsOfRequirementSpending([
      { work: "TaskAttempt", total: claudeAndCodex },
      { work: "RequirementChat", total: onlyCodex },
    ])
    expect(parts.map(({ name }) => name)).toEqual(["Requirement chats", "Tasks"])
  })

  test("a task's: one for each attempt", () => {
    const parts = partsOfTaskSpending([
      { attempt: 1, total: onlyCodex },
      { attempt: 2, total: claudeAndCodex },
    ])
    expect(parts.map(({ name }) => name)).toEqual(["Attempt 1", "Attempt 2"])
  })
})
