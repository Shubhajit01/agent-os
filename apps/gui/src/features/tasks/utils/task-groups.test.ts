import { describe, expect, test } from "bun:test"
import type { Discussion, ProjectId, SchedulerStatus, Task, TaskStatus } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import {
  everySchedulerIsPaused,
  groupOfTask,
  groupTasks,
  type ProjectScheduler,
  pausedProjectNotes,
  pauseErrorInWords,
  type TaskRow,
  taskNote,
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
    expect(groupOfTask(rowWith("done"))).toBe("Merged")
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
    expect(taskNote(rowWith("running", { task: { attempts: 2 } }))).toBe("Running, attempt 2")
    expect(taskNote(rowWith("in_review", { task: { pr: { number: 41, url: "" } } }))).toBe(
      "PR #41 in review",
    )
    expect(taskNote(rowWith("failed", { task: { note: "Tests fail" } }))).toBe("Tests fail")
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

  test("says which projects are paused and why", () => {
    expect(pausedProjectNotes([schedulerWith(true, 0), schedulerWith(false, 0)])).toEqual([
      "shop-api is paused: no forge is connected",
    ])
    const pausedByUser = {
      ...schedulerWith(true, 0),
      status: { paused: true, reason: { _tag: "PausedByUser" }, parallel: 2, inFlight: [] },
    } as const
    expect(pausedProjectNotes([pausedByUser])).toEqual(["shop-api is paused by you"])
  })

  test("a pause reason names a known error in words, and shows the text of any other", () => {
    expect(pauseErrorInWords("AgentAuthRequired", "command claude")).toBe(
      "the agent needs you to sign in again",
    )
    expect(pauseErrorInWords("GitError", "git fetch failed")).toBe("git fetch failed")
    expect(pauseErrorInWords("SomeNewError", "")).toBe("an error stopped it")
    expect(pauseErrorInWords("SomeNewError", "SomeNewError")).toBe("an error stopped it")
  })
})
