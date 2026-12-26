import { describe, expect, test } from "bun:test"
import { barHasLabel, chartScaleTo } from "./chart-scale.ts"

describe("chartScaleTo", () => {
  test("uses round amounts", () => {
    expect(chartScaleTo(7.3).lines).toEqual([0, 2, 4, 6, 8])
    expect(chartScaleTo(0.9).lines).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(chartScaleTo(3, 1).lines).toEqual([0, 1, 2, 3])
  })

  test("with nothing to show there is still one step", () => {
    expect(chartScaleTo(0).lines).toEqual([0, 1])
  })

  test.each([0.000_012, 0.03, 1, 99.99, 100.01, 12_345_678])(
    "%d fits, in one to four steps",
    (largest) => {
      const { lines, top } = chartScaleTo(largest)
      expect(top).toBeGreaterThanOrEqual(largest)
      expect(lines.length).toBeWithin(2, 6)
    },
  )
})

test("a month of bars has a label for the last day and for every fourth day before it", () => {
  const labelled = Array.from({ length: 30 }, (_, index) => index).filter((index) =>
    barHasLabel(index, 30),
  )
  expect(labelled).toEqual([1, 5, 9, 13, 17, 21, 25, 29])
})
