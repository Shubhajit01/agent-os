import { describe, expect, test } from "bun:test"
import {
  type Requirement,
  type RequirementId,
  type RequirementVersion,
  type Task,
  type TaskId,
  TaskNumber,
} from "@agent-os/domain"
import { failedTasksHint, taskLine } from "./Tasks.ts"

const plannedTask: Task = {
  id: "tsk_01JF0000000000000000000001" as TaskId,
  number: TaskNumber.make(4),
  requirementId: "req_01JF0000000000000000000001" as RequirementId,
  requirementVersion: 1 as RequirementVersion,
  dependsOn: [],
  spec: {
    title: "Add the login page",
    instructions: "",
    acceptanceCriteria: [],
    provides: [],
    needs: [],
    uses: [],
    alters: [],
    writes: [],
  },
  status: "planned",
  attempts: 0,
  attemptsBeforeLastRetry: 0,
  failedAttempts: 0,
  reworkRounds: 0,
}

describe("task line", () => {
  test("a planned task shows only its number, status and title", () => {
    expect(taskLine(plannedTask, [plannedTask])).toBe("TASK-4  planned  Add the login page")
  })

  test("a task that waits shows the numbers of the tasks it needs", () => {
    const waitingTask: Task = {
      ...plannedTask,
      id: "tsk_01JF0000000000000000000002" as TaskId,
      number: TaskNumber.make(5),
      dependsOn: [plannedTask.id],
    }
    expect(taskLine(waitingTask, [plannedTask, waitingTask])).toBe(
      "TASK-5  planned  Add the login page  (after TASK-4)",
    )
  })

  test("a task in review shows its PR and how many times it went back to the agent", () => {
    expect(
      taskLine(
        {
          ...plannedTask,
          status: "in_review",
          attempts: 2,
          reworkRounds: 1,
          pr: { number: 12, url: "http://localhost:3000/me/app/pulls/12" },
        },
        [plannedTask],
      ),
    ).toBe(
      "TASK-4  in_review  Add the login page" +
        "  PR #12 http://localhost:3000/me/app/pulls/12  (sent back 1x)  [attempt 2]",
    )
  })
})

describe("failed tasks hint", () => {
  const failedRequirement = { id: plannedTask.requirementId, status: "failed" } as Requirement
  const cancelledRequirement = {
    id: "req_01JF0000000000000000000002" as RequirementId,
    status: "cancelled",
  } as Requirement
  const requirements = [cancelledRequirement, failedRequirement]
  const failedTask: Task = { ...plannedTask, status: "failed" }
  const failedTaskOfCancelledRequirement: Task = {
    ...failedTask,
    number: TaskNumber.make(2),
    requirementId: cancelledRequirement.id,
  }

  test("a failed task gets the command that tries it again", () => {
    expect(failedTasksHint([plannedTask], requirements)).toEqual([])
    expect(failedTasksHint([failedTaskOfCancelledRequirement, failedTask], requirements)).toContain(
      "To try a failed task again: agent-os tasks retry TASK-4",
    )
  })

  test("a failed task of a cancelled requirement gets no command", () => {
    expect(failedTasksHint([failedTaskOfCancelledRequirement], requirements)).toEqual([])
  })
})
