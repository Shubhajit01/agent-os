import { describe, expect, test } from "bun:test"
import type { Discussion, Task, TaskStatus } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import {
  doneCountText,
  taskPositionText,
  taskStatusWords,
  whatToDoAboutFailedTask,
  whyTaskIsWhereItIs,
} from "./task-detail.ts"
import type { TaskRow } from "./task-groups.ts"

const rowWith = (
  status: TaskStatus,
  unfinishedDependencyNumbers: ReadonlyArray<string> = [],
  question?: string,
): TaskRow => ({
  project: { id: "prj_1", name: "shop-api" } as typeof ProjectSummary.Type,
  requirementNumber: "REQ-1",
  numberLinks: new Map(),
  task: {
    id: `tsk_${status}`,
    status,
    dependsOn: ["tsk_other"],
    spec: { writes: [] },
  } as unknown as Task,
  blockingQuestion: question === undefined ? undefined : ({ question } as Discussion),
  canBeRetried: false,
  failedDependencyNumber: undefined,
  unfinishedDependencyNumbers,
  projectIsPaused: false,
})

describe("whyTaskIsWhereItIs", () => {
  test("a planned task names what it waits for", () => {
    expect(whyTaskIsWhereItIs(rowWith("planned", ["TASK-1"]))).toBe("It waits for TASK-1 to merge.")
    expect(whyTaskIsWhereItIs(rowWith("planned", ["TASK-1", "TASK-2"]))).toBe(
      "It waits for TASK-1 and 1 more to merge.",
    )
    expect(whyTaskIsWhereItIs(rowWith("planned"))).toBe(
      "It needs nothing more. It starts when an agent is free.",
    )
  })

  test("a question comes first; a running task says what comes next", () => {
    expect(whyTaskIsWhereItIs(rowWith("planned", [], "Keep the file?"))).toBe(
      "A question blocks it: Keep the file?",
    )
    expect(whyTaskIsWhereItIs(rowWith("running"))).toBe(
      "An agent works on it now. When it finishes, the PR opens on its own.",
    )
  })

  test("a task that came back from review has a PR already", () => {
    const running = rowWith("running")
    const reworked = { ...running, task: { ...running.task, pr: { number: 41, url: "" } } }
    expect(whyTaskIsWhereItIs(reworked)).toBe(
      "An agent works on it now. Its PR needs changes. When the agent finishes, the PR is checked again.",
    )
  })
})

describe("a task that ended or stopped", () => {
  test("Merged only when a PR is merged; a failed task says Failed", () => {
    const merged = rowWith("done")
    const withPr = { ...merged, task: { ...merged.task, pr: { number: 4, url: "" } } }
    expect(taskStatusWords(withPr)).toBe("Merged")
    expect(taskStatusWords(merged)).toBe("Done")
    expect(taskStatusWords(rowWith("failed"))).toBe("Failed")
  })

  test("a stopped task says why, and when it starts again", () => {
    const planned = rowWith("planned")
    const stopped = { ...planned, task: { ...planned.task, note: "GitError: fetch failed" } }
    expect(whyTaskIsWhereItIs(stopped)).toBe(
      "The last attempt stopped: fetch failed. It starts again on its own when an agent is free.",
    )
    expect(taskStatusWords(stopped)).toBe("Starts again")
    expect(taskStatusWords({ ...stopped, projectIsPaused: true })).toBe("Stopped")
    expect(whyTaskIsWhereItIs({ ...stopped, projectIsPaused: true })).toBe(
      "The last attempt stopped: fetch failed. It starts when you resume the project.",
    )
  })
})

describe("a failed task", () => {
  test("the user can try it again, or change the requirement", () => {
    const failed = { ...rowWith("failed"), canBeRetried: true }
    expect(whatToDoAboutFailedTask(failed)).toBe(
      "When you try again, the agent goes on from the work on its branch. If it fails again, change REQ-1.",
    )
    expect(whatToDoAboutFailedTask({ ...failed, projectIsPaused: true })).toContain(
      "The work starts when you resume the project.",
    )
    expect(whatToDoAboutFailedTask({ ...failed, canBeRetried: false })).toBe(
      "REQ-1 was replaced or cancelled, so there is nothing to do.",
    )
  })

  test("a task that needs a failed one says what to do first", () => {
    const waiting = { ...rowWith("planned", ["TASK-1"]), failedDependencyNumber: "TASK-1" }
    expect(whyTaskIsWhereItIs(waiting)).toBe(
      "It waits for TASK-1, which failed. Try that task again first.",
    )
  })
})

describe("the counts", () => {
  test("place of the task, and done tasks", () => {
    const tasks = [rowWith("done").task, rowWith("planned").task]
    expect(taskPositionText(tasks[1] as Task, tasks)).toBe("2 of 2")
    expect(doneCountText(tasks)).toBe("1 of 2 done")
  })
})
