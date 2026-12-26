import { describe, expect, test } from "bun:test"
import type { Discussion, ProjectId, SchedulerStatus, Task, TaskStatus } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import {
  everySchedulerIsPaused,
  groupOfTask,
  groupTasks,
  type ProjectScheduler,
  type TaskRow,
  taskIsMerged,
  taskNote,
  tasksInOneList,
  workingAgentsText,
} from "./task-groups.ts"

const projectNamed = (id: string, name: string) =>
  ({ id, name, path: `/code/${name}`, status: "ok" }) as typeof ProjectSummary.Type

const rowWith = (
  status: TaskStatus,
  options: {
    project?: typeof ProjectSummary.Type
    question?: string
    unfinishedDependencyTitles?: ReadonlyArray<string>
    projectIsPaused?: boolean
    task?: Partial<Task>
  } = {},
): TaskRow => ({
  project: options.project ?? projectNamed("prj_1", "shop-api"),
  requirementName: "Export tasks as CSV",
  task: {
    id: `tsk_${status}`,
    status,
    attempts: 1,
    spec: { title: "CSV writer" },
    ...options.task,
  } as Task,
  blockingQuestion:
    options.question === undefined ? undefined : ({ question: options.question } as Discussion),
  unfinishedDependencyTitles: options.unfinishedDependencyTitles ?? [],
  projectIsPaused: options.projectIsPaused ?? false,
})

const schedulerWith = (paused: boolean, inFlight: number): ProjectScheduler => ({
  project: "prj_1" as ProjectId,
  projectName: "shop-api",
  status: {
    paused,
    ...(paused
      ? { reason: { _tag: "PausedByError", errorCode: "ForgeNotConnected", message: "" } }
      : {}),
    parallel: 2,
    inFlight: Array.from({ length: inFlight }),
  } as SchedulerStatus,
})

describe("groupOfTask", () => {
  test("each status goes to its group; discarded is not shown", () => {
    expect(groupOfTask(rowWith("planned"))).toBe("Planned")
    expect(groupOfTask(rowWith("claimed"))).toBe("Running")
    expect(groupOfTask(rowWith("running"))).toBe("Running")
    expect(groupOfTask(rowWith("verified"))).toBe("Running")
    expect(groupOfTask(rowWith("in_review"))).toBe("InReview")
    expect(groupOfTask(rowWith("done"))).toBe("Done")
    expect(groupOfTask(rowWith("failed"))).toBe("WaitingForYou")
    expect(groupOfTask(rowWith("discarded"))).toBeUndefined()
  })

  test("a blocking question puts the task in WaitingForYou", () => {
    expect(groupOfTask(rowWith("planned", { question: "Keep the file?" }))).toBe("WaitingForYou")
  })
})

describe("groupTasks", () => {
  test("every group in order; one project shows only its tasks", () => {
    const rows = [rowWith("planned"), rowWith("done", { project: projectNamed("prj_2", "blog") })]
    expect(groupTasks(rows, { _tag: "AllProjects" }).map((group) => group.rows.length)).toEqual([
      0, 0, 0, 1, 1,
    ])
    const blogOnly = groupTasks(rows, { _tag: "OneProject", project: "prj_2" as ProjectId })
    expect(blogOnly.flatMap((group) => group.rows.map((row) => row.project.name))).toEqual(["blog"])
  })

  test("in one list, what waits for the user is first and done tasks are last", () => {
    const rows = [
      rowWith("done"),
      rowWith("discarded"),
      rowWith("planned"),
      rowWith("failed"),
      rowWith("running"),
    ]
    expect(tasksInOneList(rows, { _tag: "AllProjects" }).map((row) => row.task.status)).toEqual([
      "failed",
      "running",
      "planned",
      "done",
    ])
  })
})

describe("taskNote", () => {
  test("says what the task waits for or does", () => {
    expect(taskNote(rowWith("planned", { question: "Keep the file?" }))).toBe(
      "Question: Keep the file?",
    )
    expect(taskNote(rowWith("planned", { unfinishedDependencyTitles: ["Login API"] }))).toBe(
      "Starts after Login API",
    )
    expect(taskNote(rowWith("planned"))).toBe("Ready to start")
    expect(taskNote(rowWith("running", { task: { attempts: 2 } }))).toBe(
      "The agent works on it, attempt 2",
    )
    expect(taskNote(rowWith("in_review", { task: { pr: { number: 41, url: "" } } }))).toBe(
      "PR #41 in review",
    )
    expect(taskNote(rowWith("failed", { task: { note: "Tests fail" } }))).toBe("Tests fail")
  })

  test("a planned task says why its last attempt stopped, or that the project is paused", () => {
    expect(taskNote(rowWith("planned", { task: { note: "GitError: fetch failed" } }))).toBe(
      "The last attempt stopped: fetch failed",
    )
    expect(taskNote(rowWith("planned", { projectIsPaused: true }))).toBe(
      "Starts when you resume the project",
    )
  })

  test("a task that ended with no PR is not merged", () => {
    const nothingToChange = rowWith("done")
    expect(taskIsMerged(nothingToChange.task)).toBe(false)
    expect(taskNote(nothingToChange)).toBe("The agent found nothing to change")
  })

  test("a task whose rework found nothing to change keeps its PR, but is not merged", () => {
    const reworked = rowWith("done", { task: { pr: { number: 7, url: "" }, note: "all is done" } })
    expect(taskIsMerged(reworked.task)).toBe(false)
    expect(taskNote(reworked)).toBe("The agent found nothing to change")
  })
})

describe("the header", () => {
  test("counts the agents at work over every project", () => {
    expect(workingAgentsText([schedulerWith(false, 1), schedulerWith(false, 1)])).toBe(
      "2 agents working",
    )
    expect(workingAgentsText([schedulerWith(false, 0)])).toBe("No agent working")
  })

  test("offers Resume all only when every scheduler is paused", () => {
    expect(everySchedulerIsPaused([schedulerWith(true, 0), schedulerWith(false, 0)])).toBe(false)
    expect(everySchedulerIsPaused([schedulerWith(true, 0)])).toBe(true)
    expect(everySchedulerIsPaused([])).toBe(false)
  })
})
