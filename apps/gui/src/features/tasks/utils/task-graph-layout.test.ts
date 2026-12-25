import { describe, expect, test } from "bun:test"
import type { Task } from "@agent-os/domain"
import fc from "fast-check"
import { layOutTaskGraph, TASK_CARD_HEIGHT, TASK_CARD_WIDTH } from "./task-graph-layout.ts"

const taskNeeding = (id: string, dependsOn: ReadonlyArray<string> = []) => ({
  task: { id, dependsOn } as unknown as Task,
})

describe("layOutTaskGraph", () => {
  test("a diamond: one row each for the start and the end, two cards in the middle", () => {
    const layout = layOutTaskGraph([
      taskNeeding("a"),
      taskNeeding("b", ["a"]),
      taskNeeding("c", ["a"]),
      taskNeeding("d", ["b", "c"]),
    ])
    const placeOf = (id: string) => layout.placedTasks.find((placed) => placed.item.task.id === id)
    expect(layout.width).toBe(2 * TASK_CARD_WIDTH + 56)
    expect(placeOf("a")).toMatchObject({ x: (TASK_CARD_WIDTH + 56) / 2, y: 0 })
    expect(placeOf("b")).toMatchObject({ x: 0, y: TASK_CARD_HEIGHT + 80 })
    expect(placeOf("c")).toMatchObject({ x: TASK_CARD_WIDTH + 56, y: TASK_CARD_HEIGHT + 80 })
    expect(placeOf("d")?.y).toBe(2 * (TASK_CARD_HEIGHT + 80))
    expect(layout.dependencyLines.map((line) => `${line.neededTask}>${line.waitingTask}`)).toEqual([
      "a>b",
      "a>c",
      "b>d",
      "c>d",
    ])
  })

  test("a task needed from another requirement does not move the card or draw a line", () => {
    const layout = layOutTaskGraph([taskNeeding("a", ["elsewhere"])])
    expect(layout.placedTasks[0]).toMatchObject({ x: 0, y: 0 })
    expect(layout.dependencyLines).toEqual([])
  })

  test("no tasks: an empty graph", () => {
    expect(layOutTaskGraph([])).toEqual({
      placedTasks: [],
      dependencyLines: [],
      width: 0,
      height: 0,
    })
  })

  test("every needed task sits in a row above the task that needs it", () => {
    const chainOfTasks = fc
      .array(fc.array(fc.nat(), { maxLength: 3 }), { minLength: 1, maxLength: 12 })
      .map((needs) =>
        needs.map((needed, index) =>
          taskNeeding(`t${index}`, index === 0 ? [] : needed.map((pick) => `t${pick % index}`)),
        ),
      )
    fc.assert(
      fc.property(chainOfTasks, (items) => {
        const layout = layOutTaskGraph(items)
        const yOf = new Map(layout.placedTasks.map((placed) => [placed.item.task.id, placed.y]))
        for (const line of layout.dependencyLines) {
          expect(yOf.get(line.neededTask) ?? 0).toBeLessThan(yOf.get(line.waitingTask) ?? 0)
        }
        expect(layout.placedTasks.length).toBe(items.length)
      }),
    )
  })
})
