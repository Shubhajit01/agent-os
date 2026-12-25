import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import { mergeRowsWithNoGap } from "./history-merge.ts"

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

  test("a quiet project alone keeps its rows: only the projects on screen set the cut", () => {
    const quiet = { rows: [at("2026-12-01T08:00:00Z"), at("2026-11-30T08:00:00Z")] }
    expect(mergeRowsWithNoGap([quiet], (row) => row).length).toBe(2)
  })
})
