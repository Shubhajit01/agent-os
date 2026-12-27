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

test("a limit shows its percentage and when it resets", () => {
  const row = onlyRowOf(
    planWith({
      name: "Weekly limit",
      usedPercent: 42.5,
      resetsAt: DateTime.makeUnsafe("2030-01-02T10:00:00Z"),
      status: "WithinLimit",
    }),
  )
  expect(row).toMatchObject({ name: "Weekly limit", used: "42% used", tone: "normal" })
  expect(row?.resets).toMatch(/^Resets on /)
})

test("a limit that is almost full warns, also when the agent does not, and is not 100%", () => {
  const row = onlyRowOf(planWith({ usedPercent: 99.6, status: "WithinLimit" }))
  expect(row).toMatchObject({ used: "99% used", tone: "near" })
})

test("a full limit is reached", () => {
  expect(onlyRowOf(planWith({ usedPercent: 100, status: "LimitReached" }))?.tone).toBe("reached")
})

test("paid extra usage is in money", () => {
  const row = onlyRowOf({
    name: "Extra usage",
    status: "Available",
    limits: [{ amount: { unit: "USD", used: 12.4, limit: 50 }, status: "WithinLimit" }],
  })
  expect(row).toMatchObject({ name: "Extra usage", used: "$12.40 of $50.00", tone: "normal" })
  expect(row?.usedPercent).toBeCloseTo(24.8)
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
  expect(onlyRowOf(credits(12.5))?.used).toBe("12.5 credits left")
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
