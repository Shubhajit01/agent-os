import { describe, expect, test } from "bun:test"
import type {
  DaemonEvent,
  PauseReason,
  ProjectId,
  RequirementId,
  Task,
  TaskId,
} from "@agent-os/domain"
import {
  type NamesInNotice,
  type NoticeSubject,
  noticeOf,
  noticeSubjectOfEvent,
  pageShowsSubject,
} from "./notice-of-event.ts"

const project = "prj_1" as ProjectId
const requirement = "req_1" as RequirementId
const task = "tsk_1" as TaskId

const names: NamesInNotice = {
  projectName: "shop-api",
  requirementNumberAndName: () => "REQ-3 Log in by email",
  task: () => ({ number: 12, requirementId: requirement, spec: { title: "Login form" } }) as Task,
}

const statusWith = (reason?: PauseReason): DaemonEvent => ({
  _tag: "SchedulerStatusChanged",
  project,
  status: {
    paused: reason !== undefined,
    ...(reason === undefined ? {} : { reason }),
    parallel: 2,
    inFlight: [],
  },
})
const pausedByError: PauseReason = { _tag: "PausedByError", errorCode: "GitError", message: "" }

describe("noticeSubjectOfEvent", () => {
  test("a plan that ended is news; a plan that starts or that the user stopped is not", () => {
    const subjectOf = (
      progress: Extract<DaemonEvent, { _tag: "PlanningProgressChanged" }>["progress"],
    ) => noticeSubjectOfEvent({ _tag: "PlanningProgressChanged", project, progress }, false)?._tag
    expect(subjectOf({ _tag: "TasksPlanned", requirement, taskCount: 2 })).toBe("TasksPlanned")
    expect(subjectOf({ _tag: "PlanningFailed", requirement, errorCode: "", message: "" })).toBe(
      "PlanningFailed",
    )
    expect(subjectOf({ _tag: "PlanningStopped", requirement })).toBeUndefined()
  })

  test("only the first status with an error is news, and never a pause by the user", () => {
    expect(noticeSubjectOfEvent(statusWith(pausedByError), false)?._tag).toBe("WorkPausedByError")
    expect(noticeSubjectOfEvent(statusWith(pausedByError), true)).toBeUndefined()
    expect(noticeSubjectOfEvent(statusWith({ _tag: "PausedByUser" }), false)).toBeUndefined()
    expect(noticeSubjectOfEvent(statusWith(), false)).toBeUndefined()
  })
})

describe("noticeOf", () => {
  test("names what happened and leads to its page", () => {
    expect(noticeOf({ _tag: "TasksPlanned", project, requirement, taskCount: 1 }, names)).toEqual({
      kind: "GoodNews",
      title: "1 task planned",
      description: "REQ-3 Log in by email",
      link: { label: "See the tasks", href: "/projects/prj_1/tasks/req_1" },
    })
    expect(noticeOf({ _tag: "TaskFailed", project, task }, names)).toEqual({
      kind: "Problem",
      title: "A task failed",
      description: "TASK-12 Login form",
      link: { label: "See why", href: "/projects/prj_1/tasks/req_1/tsk_1" },
    })
  })
})

describe("pageShowsSubject", () => {
  test("no notice of a plan on its requirement's panel or graph", () => {
    const planned: NoticeSubject = { _tag: "TasksPlanned", project, requirement, taskCount: 2 }
    expect(pageShowsSubject("/projects/prj_1/requirements/req_1", planned)).toBe(true)
    expect(pageShowsSubject("/projects/prj_1/home/req_1", planned)).toBe(true)
    expect(pageShowsSubject("/projects/prj_1/tasks/req_1/tsk_1", planned)).toBe(true)
    expect(pageShowsSubject("/projects/prj_1/requirements/req_2", planned)).toBe(false)
    expect(pageShowsSubject("/", planned)).toBe(false)
  })

  test("the Tasks tab of a paused project shows it, and so do the graphs of that project", () => {
    const paused: NoticeSubject = { _tag: "WorkPausedByError", project }
    expect(pageShowsSubject("/projects/prj_1/tasks", paused)).toBe(true)
    expect(pageShowsSubject("/projects/prj_2/tasks", paused)).toBe(false)
    expect(pageShowsSubject("/projects/prj_1/tasks/req_1", paused)).toBe(true)
    expect(pageShowsSubject("/projects/prj_2/tasks/req_9", paused)).toBe(false)
  })
})
