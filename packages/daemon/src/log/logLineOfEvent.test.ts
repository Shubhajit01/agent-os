import { describe, expect, test } from "bun:test"
import type { RequirementId, SchedulerStatus, TaskId } from "@agent-os/domain"
import { DateTime } from "effect"
import {
  logLineOfChange,
  logLineOfPlanningProgress,
  logLineOfSchedulerStatus,
} from "./logLineOfEvent.ts"

const TASK = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV" as TaskId
const names = { requirement: () => 'Requirement "CSV"', task: () => 'Task "Add login"' }

const running: SchedulerStatus = { paused: false, parallel: 2, inFlight: [] }
const pausedByError: SchedulerStatus = {
  ...running,
  paused: true,
  reason: { _tag: "PausedByError", errorCode: "AgentAuthRequired", message: "sign in first" },
}

describe("logLineOfChange", () => {
  test("a failed task is an error with its reason", () => {
    expect(
      logLineOfChange({ type: "task.failed", payload: { task: TASK, note: "tests fail" } }, names),
    ).toEqual({ level: "Error", message: 'Task "Add login" failed', details: "tests fail" })
  })

  test("an edge of a plan has no line", () => {
    expect(
      logLineOfChange({ type: "task.edge.added", payload: { from: TASK, to: TASK } }, names),
    ).toBeUndefined()
  })
})

describe("logLineOfPlanningProgress", () => {
  test("only a plan that failed has a line, with its reason", () => {
    const requirement = "req_01ARZ3NDEKTSV4RRFFQ69G5FAV" as RequirementId
    const failed = {
      _tag: "PlanningFailed",
      requirement,
      errorCode: "InvalidPlan",
      message: "a loop",
    } as const
    expect(logLineOfPlanningProgress(failed, 'Requirement "CSV"')).toEqual({
      level: "Error",
      message: 'Planning of Requirement "CSV" failed',
      details: "InvalidPlan: a loop",
    })
    const planned = { _tag: "TasksPlanned", requirement, taskCount: 2 } as const
    expect(logLineOfPlanningProgress(planned, 'Requirement "CSV"')).toBeUndefined()
  })
})

describe("logLineOfSchedulerStatus", () => {
  test("a pause by an error is an error with its code, once", () => {
    expect(logLineOfSchedulerStatus(running, pausedByError)).toEqual({
      level: "Error",
      message: "Work paused because of an error",
      details: "AgentAuthRequired: sign in first",
    })
    expect(logLineOfSchedulerStatus(pausedByError, { ...pausedByError })).toBeUndefined()
  })

  test("a usage limit has one line when it is reached, and one when work goes on", () => {
    const waiting: SchedulerStatus = {
      ...running,
      usageLimitWait: { triesAgainAt: DateTime.makeUnsafe("2026-12-27T18:00:00Z") },
    }
    expect(logLineOfSchedulerStatus(running, waiting)).toEqual({
      level: "Warning",
      message: "The agent reached its usage limit",
      details: "Tasks start again at 2026-12-27T18:00:00.000Z",
    })
    expect(logLineOfSchedulerStatus(waiting, { ...waiting })).toBeUndefined()
    expect(logLineOfSchedulerStatus(waiting, running)?.message).toBe(
      "Work goes on after the usage limit",
    )
  })

  test("the first status of a project that works has no line; a resume has one", () => {
    expect(logLineOfSchedulerStatus(undefined, running)).toBeUndefined()
    expect(logLineOfSchedulerStatus(pausedByError, running)?.message).toBe("Work goes on")
  })
})
