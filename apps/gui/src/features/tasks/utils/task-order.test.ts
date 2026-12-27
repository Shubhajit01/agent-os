import { describe, expect, test } from "bun:test"
import type { Task, TaskId } from "@agent-os/domain"
import { neighborsOfTask, tasksBreadthFirst } from "./task-order.ts"

const taskNeeding = (id: string, dependsOn: ReadonlyArray<string> = []) => ({
  task: { id, dependsOn } as unknown as Task,
})

const idsOf = (items: ReadonlyArray<{ readonly task: Task }>) =>
  items.map((item) => String(item.task.id))

describe("tasksBreadthFirst", () => {
  test("first the tasks that need nothing, then the tasks that wait only for those", () => {
    const items = [
      taskNeeding("deep", ["left", "right"]),
      taskNeeding("start"),
      taskNeeding("left", ["start"]),
      taskNeeding("other-start"),
      taskNeeding("right", ["start"]),
    ]
    expect(idsOf(tasksBreadthFirst(items))).toEqual([
      "start",
      "other-start",
      "left",
      "right",
      "deep",
    ])
  })

  test("a task comes after every task it needs, also when one of them is near the start", () => {
    const items = [
      taskNeeding("start"),
      taskNeeding("end", ["start", "middle"]),
      taskNeeding("middle", ["start"]),
    ]
    expect(idsOf(tasksBreadthFirst(items))).toEqual(["start", "middle", "end"])
  })

  test("a needed task of another requirement does not hold a task back", () => {
    expect(idsOf(tasksBreadthFirst([taskNeeding("a", ["elsewhere"])]))).toEqual(["a"])
  })
})

describe("neighborsOfTask", () => {
  test("the tasks before and after; none at the ends", () => {
    const items = [taskNeeding("a"), taskNeeding("b"), taskNeeding("c")]
    expect(neighborsOfTask("a" as TaskId, items)).toEqual({
      previous: undefined,
      next: "b" as TaskId,
    })
    expect(neighborsOfTask("b" as TaskId, items)).toEqual({
      previous: "a" as TaskId,
      next: "c" as TaskId,
    })
    expect(neighborsOfTask("c" as TaskId, items).next).toBeUndefined()
  })
})
