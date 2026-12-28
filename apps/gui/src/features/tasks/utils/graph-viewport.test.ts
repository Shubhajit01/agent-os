import { describe, expect, test } from "bun:test"
import fc from "fast-check"
import { fittedViewport, openingViewport, viewportThatShows, zoomedAt } from "./graph-viewport.ts"

const canvas = { width: 800, height: 600 }

describe("graph viewport", () => {
  test("zoom keeps the point of the graph under the pointer there", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -500, max: 500 }),
        fc.double({ min: 0.1, max: 10, noNaN: true }),
        (x, y, factor) => {
          const anchor = { x: 300, y: 200 }
          const before = { x, y, scale: 1 }
          const after = zoomedAt(before, anchor, factor)
          expect((anchor.x - after.x) / after.scale).toBeCloseTo(anchor.x - before.x, 6)
          expect((anchor.y - after.y) / after.scale).toBeCloseTo(anchor.y - before.y, 6)
        },
      ),
    )
  })

  test("a small graph is fitted in the middle at its own size", () => {
    expect(fittedViewport({ x: 0, y: 0, width: 200, height: 100 }, canvas)).toEqual({
      x: 300,
      y: 250,
      scale: 1,
    })
  })

  test("a large graph opens at a readable size, at its top left", () => {
    expect(openingViewport({ x: 0, y: 0, width: 4000, height: 3000 }, canvas)).toEqual({
      x: 48,
      y: 48,
      scale: 0.6,
    })
  })

  test("a card outside the canvas is moved into it, and a card in it stays", () => {
    const viewport = { x: 0, y: 0, scale: 1 }
    const inside = { x: 100, y: 100, width: 300, height: 72 }
    expect(viewportThatShows(viewport, inside, canvas)).toEqual(viewport)
    const outside = { x: 1000, y: -200, width: 300, height: 72 }
    expect(viewportThatShows(viewport, outside, canvas)).toEqual({ x: -524, y: 224, scale: 1 })
  })
})
