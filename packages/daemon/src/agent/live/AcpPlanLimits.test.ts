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

test("a window is counted in minutes; a month has no fixed length", () => {
  expect(onlyLimitOf({ window: "PT5H" })?.windowMinutes).toBe(300)
  expect(onlyLimitOf({ window: "P7D" })?.windowMinutes).toBe(10_080)
  expect(onlyLimitOf({ window: "PT90M" })?.windowMinutes).toBe(90)
  expect(onlyLimitOf({ window: "P1M" })).toEqual({ status: "WithinLimit" })
})

test("an agent can refuse work below 100 percent: the group is used up", () => {
  const meters = [{ meterId: "primary", usedPercent: 97 }]
  expect(planLimitsOfQuotaPools([{ poolId: "codex", state: "exhausted", meters }])).toEqual([
    { status: "UsedUp", limits: [{ usedPercent: 97, status: "WithinLimit" }] },
  ])
})

test("used-up credits with no limit in them stay", () => {
  const credits = { poolId: "credits", label: "Credits", state: "exhausted", meters: [] }
  expect(planLimitsOfQuotaPools([credits])).toEqual([
    { name: "Credits", status: "UsedUp", limits: [] },
  ])
})

test("a group with no state is used up when one of its limits is reached", () => {
  const meters = [{ meterId: "primary", usedPercent: 100 }]
  expect(planLimitsOfQuotaPools([{ poolId: "codex", meters }])[0]?.status).toBe("UsedUp")
})

test("a group that is off, or in a state that we do not know, is left out", () => {
  const meters = [{ meterId: "m", usedPercent: 10 }]
  expect(
    planLimitsOfQuotaPools([
      { poolId: "a", state: "unavailable", meters },
      { poolId: "b", state: "a new state", meters },
    ]),
  ).toEqual([])
})
