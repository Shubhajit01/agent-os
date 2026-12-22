import { describe, expect, test } from "bun:test"
import type { RequirementId, RequirementVersion, Task, TaskId } from "@agent-os/domain"
import { taskLine } from "./Tasks.ts"

const plannedTask: Task = {
  id: "tsk_01JF0000000000000000000001" as TaskId,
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
  reworkRounds: 0,
}

describe("task line", () => {
  test("a planned task shows only its id, status and title", () => {
    expect(taskLine(plannedTask)).toBe(
      "tsk_01JF0000000000000000000001  planned  Add the login page",
    )
  })

  test("a task in review shows its PR and how many times it went back to the agent", () => {
    expect(
      taskLine({
        ...plannedTask,
        status: "in_review",
        attempts: 2,
        reworkRounds: 1,
        pr: { number: 12, url: "http://localhost:3000/me/app/pulls/12" },
      }),
    ).toBe(
      "tsk_01JF0000000000000000000001  in_review  Add the login page" +
        "  PR #12 http://localhost:3000/me/app/pulls/12  (sent back 1x)  [attempt 2]",
    )
  })
})
