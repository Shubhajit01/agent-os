import { describe, expect, test } from "bun:test"
import type { Task } from "@agent-os/domain"
import fc from "fast-check"
import { layOutTaskGraph, TASK_CARD_HEIGHT, TASK_CARD_WIDTH } from "./task-graph-layout.ts"
import { tasksBreadthFirst } from "./task-order.ts"

const taskNeeding = (id: string, dependsOn: ReadonlyArray<string> = []) => ({
  task: { id, dependsOn } as unknown as Task,
})

const tasksThatNeedEarlierTasks = fc
  .array(fc.array(fc.nat(), { maxLength: 3 }), { minLength: 1, maxLength: 10 })
  .map((needs) =>
    needs.map((needed, index) =>
      taskNeeding(
        `t${index}`,
        index === 0 ? [] : [...new Set(needed.map((pick) => `t${pick % index}`))],
      ),
    ),
  )

describe("layOutTaskGraph", () => {
  test("a diamond: the start on top, two cards side by side, the end at the bottom", async () => {
    const layout = await layOutTaskGraph([
      taskNeeding("a"),
      taskNeeding("b", ["a"]),
      taskNeeding("c", ["a"]),
      taskNeeding("d", ["b", "c"]),
    ])
    const placeOf = (id: string) => layout.placedTasks.find((placed) => placed.item.task.id === id)
    expect(placeOf("a")?.y).toBe(0)
    expect(placeOf("b")?.y).toBe(placeOf("c")?.y ?? -1)
    expect(placeOf("b")?.x).not.toBe(placeOf("c")?.x)
    expect(placeOf("d")?.y).toBeGreaterThan(placeOf("b")?.y ?? 0)
    expect(
      layout.dependencyLines.map((line) => `${line.neededTask}>${line.waitingTask}`).sort(),
    ).toEqual(["a>b", "a>c", "b>d", "c>d"])
    expect(layout.dependencyLines[0]?.path).toStartWith("M ")
  })

  test("every task that needs nothing sits in the top row, even beside a long chain", async () => {
    const layout = await layOutTaskGraph([
      taskNeeding("a"),
      taskNeeding("b", ["a"]),
      taskNeeding("c", ["b"]),
      taskNeeding("e"),
      taskNeeding("d", ["c", "e"]),
    ])
    const yOf = (id: string) => layout.placedTasks.find((placed) => placed.item.task.id === id)?.y
    expect(yOf("e")).toBe(0)
    expect(yOf("a")).toBe(0)
  })

  test("a task needed from another requirement draws no line", async () => {
    const layout = await layOutTaskGraph([taskNeeding("a", ["elsewhere"])])
    expect(layout.placedTasks).toHaveLength(1)
    expect(layout.dependencyLines).toEqual([])
  })

  test("every needed task sits fully above the task that needs it", async () => {
    await fc.assert(
      fc.asyncProperty(tasksThatNeedEarlierTasks, async (items) => {
        const layout = await layOutTaskGraph(items)
        const yOf = new Map(layout.placedTasks.map((placed) => [placed.item.task.id, placed.y]))
        for (const line of layout.dependencyLines) {
          expect((yOf.get(line.neededTask) ?? 0) + TASK_CARD_HEIGHT).toBeLessThanOrEqual(
            yOf.get(line.waitingTask) ?? 0,
          )
        }
        expect(layout.placedTasks).toHaveLength(items.length)
      }),
      { numRuns: 30 },
    )
  })

  test("a card sits in the middle over its two waiting cards, and lines join the middles of cards", async () => {
    const layout = await layOutTaskGraph([
      taskNeeding("a"),
      taskNeeding("b", ["a"]),
      taskNeeding("c", ["a"]),
      taskNeeding("d", ["b", "c"]),
    ])
    const middleOf = (id: string) =>
      (layout.placedTasks.find((placed) => placed.item.task.id === id)?.x ?? 0) +
      TASK_CARD_WIDTH / 2
    expect(middleOf("a")).toBe((middleOf("b") + middleOf("c")) / 2)
    expect(middleOf("d")).toBe(middleOf("a"))
    for (const line of layout.dependencyLines) {
      expect(line.path).toStartWith(`M ${middleOf(line.neededTask)} `)
      expect(line.path).toContain(`L ${middleOf(line.waitingTask)} `)
    }
  })

  test("row by row from left to right, the cards are in breadth first order", async () => {
    await fc.assert(
      fc.asyncProperty(tasksThatNeedEarlierTasks, async (items) => {
        const breadthFirst = tasksBreadthFirst(items)
        const { placedTasks } = await layOutTaskGraph(breadthFirst)
        const rowByRow = [...placedTasks].sort((one, other) => one.y - other.y || one.x - other.x)
        expect(rowByRow.map((placed) => placed.item)).toEqual([...breadthFirst])
      }),
      { numRuns: 100 },
    )
  })
})
