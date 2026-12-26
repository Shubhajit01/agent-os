import { describe, expect, test } from "bun:test"
import type { Discussion, Task, TaskStatus } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { mergedCountText, taskPositionText, whyTaskIsWhereItIs } from "./task-detail.ts"
import type { TaskRow } from "./task-groups.ts"

const rowWith = (
  status: TaskStatus,
  unfinishedDependencyTitles: ReadonlyArray<string> = [],
  question?: string,
): TaskRow => ({
  project: { id: "prj_1", name: "shop-api" } as typeof ProjectSummary.Type,
  requirementName: "Add login with email",
  task: {
    id: `tsk_${status}`,
    status,
    dependsOn: ["tsk_other"],
    spec: { writes: [] },
  } as unknown as Task,
  blockingQuestion: question === undefined ? undefined : ({ question } as Discussion),
  unfinishedDependencyTitles,
})

describe("whyTaskIsWhereItIs", () => {
  test("a planned task names what it waits for", () => {
    expect(whyTaskIsWhereItIs(rowWith("planned", ["Login API"]))).toBe(
      "It waits for Login API to merge.",
    )
    expect(whyTaskIsWhereItIs(rowWith("planned", ["Login API", "Users table"]))).toBe(
      "It waits for Login API and 1 more to merge.",
    )
    expect(whyTaskIsWhereItIs(rowWith("planned"))).toBe(
      "It needs nothing more. It starts when an agent is free.",
    )
  })

  test("a question comes first; a running task says its needs are merged", () => {
    expect(whyTaskIsWhereItIs(rowWith("planned", [], "Keep the file?"))).toBe(
      "A question blocks it: Keep the file?",
    )
    expect(whyTaskIsWhereItIs(rowWith("running"))).toBe("Every task it needs is merged.")
  })
})

describe("the counts", () => {
  test("place of the task, and merged tasks", () => {
    const tasks = [rowWith("done").task, rowWith("planned").task]
    expect(taskPositionText(tasks[1] as Task, tasks)).toBe("Task 2 of 2")
    expect(mergedCountText(tasks)).toBe("1 of 2 merged")
  })
})
