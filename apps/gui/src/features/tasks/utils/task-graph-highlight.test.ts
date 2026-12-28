import { describe, expect, test } from "bun:test"
import type { TaskId } from "@agent-os/domain"
import { progressOfNeededWork, taskAndItsNeighbors } from "./task-graph-highlight.ts"

const id = (name: string) => name as TaskId

describe("task graph highlight", () => {
  test("a pointed task keeps the tasks it needs and the tasks that need it", () => {
    const dependencies = [
      { neededTask: id("a"), waitingTask: id("b") },
      { neededTask: id("b"), waitingTask: id("c") },
      { neededTask: id("c"), waitingTask: id("d") },
    ]
    expect([...taskAndItsNeighbors(id("b"), dependencies)].sort()).toEqual([
      id("a"),
      id("b"),
      id("c"),
    ])
  })

  test("a line says whether the work it waits for is done, under way or not started", () => {
    expect(progressOfNeededWork("Done")).toBe("NeededWorkIsDone")
    expect(progressOfNeededWork("InReview")).toBe("NeededWorkIsUnderWay")
    expect(progressOfNeededWork("WaitingForYou")).toBe("NeededWorkIsNotStarted")
  })
})
