import { describe, expect, test } from "bun:test"
import type { AttemptInFlight, PauseReason, ProjectId, Task, TaskId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { pausedProjects } from "./paused-project.ts"
import type { ProjectScheduler, TaskRow } from "./task-groups.ts"

const taskRow = (id: string, number: number): TaskRow => ({
  project: { id: "prj_1", name: "shop-api" } as typeof ProjectSummary.Type,
  requirementNumber: "REQ-1",
  numberLinks: new Map(),
  task: { id, number } as Task,
  blockingQuestion: undefined,
  canBeRetried: false,
  failedDependencyNumber: undefined,
  unfinishedDependencyNumbers: [],
  projectIsPaused: true,
})
const rows = [taskRow("tsk_api", 11), taskRow("tsk_form", 12)]

const pausedScheduler = (reason: PauseReason, ...tasksAtWork: Array<string>): ProjectScheduler => ({
  project: "prj_1" as ProjectId,
  projectName: "shop-api",
  numberLinks: new Map(),
  status: {
    paused: true,
    reason,
    parallel: 2,
    inFlight: tasksAtWork.map((task) => ({ task }) as AttemptInFlight),
  },
})

describe("pausedProjects", () => {
  test("an error names the task that met it and the task that still runs", () => {
    const reason: PauseReason = {
      _tag: "PausedByError",
      errorCode: "GitError",
      message: "cannot lock ref",
      task: "tsk_api" as TaskId,
    }
    expect(pausedProjects([pausedScheduler(reason, "tsk_form")], rows)).toEqual([
      {
        project: "prj_1" as ProjectId,
        projectName: "shop-api",
        numberLinks: new Map(),
        whyItPaused: "TASK-11 met an error: cannot lock ref",
        whatHappensNow:
          "An agent still works on TASK-12 and finishes it. No other task starts before you resume.",
        repair: undefined,
      },
    ])
  })

  test("a problem that the user can repair leads to its page", () => {
    const [paused] = pausedProjects(
      [pausedScheduler({ _tag: "PausedByError", errorCode: "ForgeNotConnected", message: "" })],
      rows,
    )
    expect(paused?.whyItPaused).toBe("An error: no forge is connected")
    expect(paused?.repair).toEqual({ label: "Connect a forge", href: "/setup" })
  })

  test("a pause by the user stops the agents that still work", () => {
    const [paused] = pausedProjects([pausedScheduler({ _tag: "PausedByUser" }, "tsk_form")], rows)
    expect(paused?.whatHappensNow).toBe("The agents stop now. No task starts before you resume.")
  })

  test("a pause by the user; a project that works is not in the list", () => {
    const byUser = pausedScheduler({ _tag: "PausedByUser" })
    const working = { ...byUser, status: { paused: false, parallel: 2, inFlight: [] } }
    expect(pausedProjects([working, byUser], rows).map((paused) => paused.whyItPaused)).toEqual([
      "You paused it.",
    ])
  })
})
