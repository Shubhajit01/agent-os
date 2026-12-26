import { describe, expect, test } from "bun:test"
import type { Task, TaskStatus } from "@agent-os/domain"
import { plannedTasksHeading, whatHappensWithTasksNow } from "./planned-tasks.ts"

const tasksWith = (...statuses: ReadonlyArray<TaskStatus>) =>
  statuses.map((status, index) => ({ status, spec: { title: `Task ${index + 1}` } }) as Task)

describe("plannedTasksHeading", () => {
  test("it counts the tasks, then the done ones", () => {
    expect(plannedTasksHeading(tasksWith("planned"))).toBe("1 task planned")
    expect(plannedTasksHeading(tasksWith("running", "planned"))).toBe("2 tasks planned")
    expect(plannedTasksHeading(tasksWith("done", "planned"))).toBe("1 of 2 tasks done")
  })
})

describe("whatHappensWithTasksNow", () => {
  test("it says what runs, what waits, or that it is over", () => {
    const now = (...statuses: ReadonlyArray<TaskStatus>) =>
      whatHappensWithTasksNow(tasksWith(...statuses), false)
    expect(now("planned", "planned")).toBe("The tasks start on their own.")
    expect(now("done", "running")).toBe("An agent works on “Task 2”.")
    expect(now("claimed", "running")).toBe("Agents work on 2 tasks.")
    expect(now("in_review", "planned")).toBe("1 task waits to merge.")
    expect(now("running", "failed")).toBe("“Task 2” failed.")
    expect(now("done", "done")).toBe("Nothing more to do.")
  })

  test("a paused project says so, and which task an agent still finishes", () => {
    expect(whatHappensWithTasksNow(tasksWith("planned"), true)).toBe("Work is paused.")
    expect(whatHappensWithTasksNow(tasksWith("running", "planned"), true)).toBe(
      "Work is paused. An agent works on “Task 1”.",
    )
  })
})
