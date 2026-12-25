import { describe, expect, test } from "bun:test"
import {
  attentionLevelOfChange,
  type Change,
  changeBlocksWork,
  DiscussionId,
  RequirementId,
  TaskId,
} from "./index.ts"

const task = TaskId.make("tsk_01JZ0000000000000000000000")

describe("attentionLevelOfChange", () => {
  test("a question from an agent blocks work", () => {
    const change: Change = {
      type: "discussion.opened",
      payload: {
        discussion: DiscussionId.make("dsc_01JZ0000000000000000000000"),
        requirement: RequirementId.make("req_01JZ0000000000000000000000"),
        question: "Keep the partial file?",
        blocks: [task],
      },
    }
    expect(attentionLevelOfChange(change)).toBe("blocksWork")
  })

  test("a failed task needs a decision soon", () => {
    expect(
      attentionLevelOfChange({ type: "task.failed", payload: { task, note: "tests fail" } }),
    ).toBe("decisionSoon")
  })

  test("a merged task is good news", () => {
    const change: Change = {
      type: "task.done",
      payload: { task, result: { kind: "merged", commit: "abc" } },
    }
    expect(attentionLevelOfChange(change)).toBe("goodNews")
  })

  test("a started attempt is routine", () => {
    expect(attentionLevelOfChange({ type: "task.started", payload: { task, attempt: 1 } })).toBe(
      "routine",
    )
  })

  test("changeBlocksWork is true only for the changes that block work", () => {
    expect(
      changeBlocksWork({
        type: "requirement.plan.approval.asked",
        payload: { requirement: RequirementId.make("req_01JZ0000000000000000000000") },
      }),
    ).toBe(true)
    expect(changeBlocksWork({ type: "task.failed", payload: { task, note: "tests fail" } })).toBe(
      false,
    )
  })
})
