import { describe, expect, test } from "bun:test"
import type { Task } from "@agent-os/domain"
import fc from "fast-check"
import { layOutTaskGraph, TASK_CARD_HEIGHT } from "./task-graph-layout.ts"

const taskNeeding = (id: string, dependsOn: ReadonlyArray<string> = []) => ({
  task: { id, dependsOn } as unknown as Task,
})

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
    const tasksThatNeedEarlierTasks = fc
      .array(fc.array(fc.nat(), { maxLength: 3 }), { minLength: 1, maxLength: 10 })
      .map((needs) =>
        needs.map((needed, index) =>
          taskNeeding(`t${index}`, index === 0 ? [] : needed.map((pick) => `t${pick % index}`)),
        ),
      )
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
})
