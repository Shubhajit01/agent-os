import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import { dayNameOf, groupRowsByDay } from "./activity-days.ts"

const now = new Date(2026, 11, 25, 14, 0)

describe("groupRowsByDay", () => {
  test("rows go under Today, Yesterday, then the date, in their order", () => {
    const at = (day: number, hour: number) =>
      DateTime.makeUnsafe(new Date(2026, 11, day, hour, 0).toISOString())
    const rows = [at(25, 13), at(25, 9), at(24, 18), at(22, 10)]
    const days = groupRowsByDay(rows, (row) => row, now)
    expect(days.map((day) => [day.name, day.rows.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
      ["Dec 22", 1],
    ])
  })

  test("just after midnight, the evening before is Yesterday", () => {
    expect(dayNameOf(new Date(2026, 11, 24, 23, 59), new Date(2026, 11, 25, 0, 1))).toBe(
      "Yesterday",
    )
  })
})
