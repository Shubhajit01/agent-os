import { describe, expect, test } from "bun:test"
import type { SchedulerStatus, TaskId } from "@agent-os/domain"
import { logLineOfChange, logLineOfSchedulerStatus } from "./logLineOfEvent.ts"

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

describe("logLineOfSchedulerStatus", () => {
  test("a pause by an error is an error with its code, once", () => {
    expect(logLineOfSchedulerStatus(running, pausedByError)).toEqual({
      level: "Error",
      message: "Work paused because of an error",
      details: "AgentAuthRequired: sign in first",
    })
    expect(logLineOfSchedulerStatus(pausedByError, { ...pausedByError })).toBeUndefined()
  })

  test("the first status of a project that works has no line; a resume has one", () => {
    expect(logLineOfSchedulerStatus(undefined, running)).toBeUndefined()
    expect(logLineOfSchedulerStatus(pausedByError, running)?.message).toBe("Work goes on")
  })
})
