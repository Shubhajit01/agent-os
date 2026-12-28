import { describe, expect, test } from "bun:test"
import type { Task, TaskId } from "@agent-os/domain"
import { arrangedTaskGraph, boundsOfCards } from "./task-graph-arrangement.ts"
import { layOutTaskGraph } from "./task-graph-layout.ts"

const taskNeeding = (id: string, dependsOn: ReadonlyArray<string> = []) => ({
  task: { id, dependsOn } as unknown as Task,
})

const chain = () => layOutTaskGraph([taskNeeding("a"), taskNeeding("b", ["a"])])

describe("arrangedTaskGraph", () => {
  test("a moved card sits where the user put it, and its line ends there", async () => {
    const arranged = arrangedTaskGraph(
      await chain(),
      new Map([["b" as TaskId, { x: 600, y: 400 }]]),
    )
    expect(arranged.placedTasks[1]).toMatchObject({ x: 600, y: 400 })
    expect(arranged.dependencyLines[0]?.path).toEndWith("L 752 400")
  })

  test("a card put above the card it needs still gets a line into its top", async () => {
    const arranged = arrangedTaskGraph(await chain(), new Map([["b" as TaskId, { x: 0, y: -300 }]]))
    expect(arranged.dependencyLines[0]?.path).toEndWith("L 152 -300")
  })

  test("without moves the layout stays as it is", async () => {
    const layout = await chain()
    expect(arrangedTaskGraph(layout, new Map())).toBe(layout)
  })

  test("the bounds hold every card, also one moved to the left of the graph", () => {
    expect(
      boundsOfCards([
        { x: -100, y: 0 },
        { x: 0, y: 200 },
      ]),
    ).toEqual({
      x: -100,
      y: 0,
      width: 404,
      height: 272,
    })
  })
})
