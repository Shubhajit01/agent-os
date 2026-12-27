import { expect, test } from "bun:test"
import type { PlanLimitGroup } from "@agent-os/domain"
import { DateTime } from "effect"
import { planLimitRowGroupsOf } from "./plan-limit-rows.ts"

const planWith = (...limits: PlanLimitGroup["limits"]): PlanLimitGroup => ({
  name: "Plan usage",
  status: "Available",
  limits,
})

const onlyRowOf = (group: PlanLimitGroup) => planLimitRowGroupsOf([group])[0]?.rows[0]

const now = new Date("2030-01-01T10:00:00Z")

test("a limit shows what is left and how long until it resets", () => {
  const limit = planWith({
    name: "5-hour limit",
    usedPercent: 42.5,
    resetsAt: DateTime.makeUnsafe("2030-01-01T13:59:00Z"),
    windowMinutes: 300,
    status: "WithinLimit",
  })
  const row = planLimitRowGroupsOf([limit], now)[0]?.rows[0]
  expect(row).toMatchObject({ name: "5-hour limit", amount: "58%", word: "left", tone: "normal" })
  expect(row?.reset?.timeLeft).toBe("3h 59m")
  expect(row?.percentLeftAtEvenPace).toBeCloseTo((100 * 239) / 300)
})

test("a reset that has passed shows no time and no pace", () => {
  const limit = planWith({
    usedPercent: 10,
    resetsAt: DateTime.makeUnsafe("2030-01-01T09:00:00Z"),
    windowMinutes: 300,
    status: "WithinLimit",
  })
  const row = planLimitRowGroupsOf([limit], now)[0]?.rows[0]
  expect(row?.reset).toBeUndefined()
  expect(row?.percentLeftAtEvenPace).toBeUndefined()
})

test("a limit that is almost full warns, and does not read 0% left", () => {
  const row = onlyRowOf(planWith({ usedPercent: 99.6, status: "WithinLimit" }))
  expect(row).toMatchObject({ amount: "1%", tone: "near" })
})

test("a full limit is reached", () => {
  const row = onlyRowOf(planWith({ usedPercent: 100, status: "LimitReached" }))
  expect(row).toMatchObject({ amount: "0%", tone: "reached" })
})

test("paid extra usage also says the money", () => {
  const row = onlyRowOf({
    name: "Extra usage",
    status: "Available",
    limits: [{ amount: { unit: "USD", used: 12.4, limit: 50 }, status: "WithinLimit" }],
  })
  expect(row).toMatchObject({ name: "Extra usage", amount: "76%", detail: "$12.40 of $50.00" })
})

test("the credits of a user who bought none do not show; bought credits do", () => {
  const credits = (remaining: number): PlanLimitGroup => ({
    name: "Credits",
    status: remaining === 0 ? "UsedUp" : "Available",
    limits: [
      {
        amount: { unit: "credits", remaining },
        status: remaining === 0 ? "LimitReached" : "WithinLimit",
      },
    ],
  })
  expect(planLimitRowGroupsOf([credits(0)])).toEqual([])
  expect(planLimitRowGroupsOf([{ name: "Credits", status: "UsedUp", limits: [] }])).toEqual([])
  expect(onlyRowOf(credits(12.5))).toMatchObject({ amount: "12.5 credits", word: "left" })
})

test("a plan can be used up before a limit is full", () => {
  const plan = planWith({ usedPercent: 90, status: "WithinLimit" })
  const isUsedUp = (group: PlanLimitGroup) =>
    planLimitRowGroupsOf([group])[0]?.isUsedUpBeforeItsLimits
  expect(isUsedUp({ ...plan, status: "UsedUp" })).toBe(true)
  expect(isUsedUp(plan)).toBe(false)
  const full = planWith({ usedPercent: 100, status: "LimitReached" })
  expect(isUsedUp({ ...full, status: "UsedUp" })).toBe(false)
})
