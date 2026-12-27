import { expect, test } from "bun:test"
import { DateTime } from "effect"
import { planLimitsOfQuotaPools } from "./AcpPlanLimits.ts"

const onlyLimitOf = (meter: object) =>
  planLimitsOfQuotaPools([{ poolId: "plan", meters: [{ meterId: "m", ...meter }] }])[0]?.limits[0]

test("a value that the agent does not give is absent, not 0", () => {
  expect(onlyLimitOf({ usedPercent: null, resetsAt: "not a time", used: 3 })).toEqual({
    status: "WithinLimit",
  })
})

test("a balance and a spend limit keep their unit", () => {
  expect(onlyLimitOf({ unit: "credits", remaining: 0 })?.amount).toEqual({
    unit: "credits",
    remaining: 0,
  })
  expect(onlyLimitOf({ unit: "USD", used: 12.4, limit: 50 })?.amount).toEqual({
    unit: "USD",
    used: 12.4,
    limit: 50,
  })
})

test("a limit is reached when the agent says so, or at 100 percent", () => {
  expect(onlyLimitOf({ status: "exceeded" })?.status).toBe("LimitReached")
  expect(onlyLimitOf({ usedPercent: 100 })?.status).toBe("LimitReached")
  expect(onlyLimitOf({ status: "a new status", usedPercent: 20 })?.status).toBe("WithinLimit")
})

test("a reset time with an offset becomes UTC", () => {
  expect(onlyLimitOf({ resetsAt: "2026-12-27T20:00:00+02:00" })?.resetsAt).toEqual(
    DateTime.makeUnsafe("2026-12-27T18:00:00Z"),
  )
})
