import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import { dayNameOf, groupRowsByDay, mergeRowsWithNoGap } from "./activity-days.ts"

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

describe("mergeRowsWithNoGap", () => {
  const at = (iso: string) => DateTime.makeUnsafe(iso)
  test("a busy project's unloaded entries leave no gap: the list stops where it stopped", () => {
    const busy = {
      rows: [at("2026-12-25T10:00:00Z"), at("2026-12-25T09:59:00Z")],
      oldestLoadedAtWhenMoreIsOlder: at("2026-12-25T09:59:00Z"),
    }
    const quiet = { rows: [at("2026-12-25T09:59:30Z"), at("2026-12-01T08:00:00Z")] }
    expect(mergeRowsWithNoGap([busy, quiet], (row) => row).map(DateTime.formatIso)).toEqual([
      "2026-12-25T10:00:00.000Z",
      "2026-12-25T09:59:30.000Z",
      "2026-12-25T09:59:00.000Z",
    ])
  })

  test("when every project loaded all its history, every row shows", () => {
    const rows = mergeRowsWithNoGap(
      [{ rows: [at("2026-12-01T08:00:00Z")] }, { rows: [at("2026-12-25T08:00:00Z")] }],
      (row) => row,
    )
    expect(rows.length).toBe(2)
  })
})
