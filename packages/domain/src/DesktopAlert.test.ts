import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import {
  CHANGE_TYPES_THAT_BLOCK_WORK,
  DiscussionId,
  desktopAlertOfChange,
  desktopAlertOfPermissionRequest,
  PermissionRequestId,
  ProjectId,
  RequirementId,
  TaskId,
} from "./index.ts"

const task = TaskId.make("tsk_01JZ0000000000000000000000")
const requirement = RequirementId.make("req_01JZ0000000000000000000000")

describe("desktopAlertOfChange", () => {
  test("each change type that blocks work has its alert text here", () => {
    expect([...CHANGE_TYPES_THAT_BLOCK_WORK].sort()).toEqual([
      "discussion.opened",
      "requirement.plan.approval.asked",
    ])
  })

  test("a question names the project and shows the question, cut when long", () => {
    const alert = desktopAlertOfChange("shop", {
      type: "discussion.opened",
      payload: {
        discussion: DiscussionId.make("dsc_01JZ0000000000000000000000"),
        requirement,
        question: "Keep the partial file? ".repeat(20),
        blocks: [task],
      },
    })
    expect(alert?.title).toBe("shop: an agent asks you")
    expect(alert?.body.length).toBe(200)
    expect(alert?.body.endsWith("…")).toBe(true)
  })

  test("a plan that waits for approval names the project", () => {
    const alert = desktopAlertOfChange("shop", {
      type: "requirement.plan.approval.asked",
      payload: { requirement },
    })
    expect(alert?.title).toBe("shop: a plan waits for you")
  })

  test("a change that does not block work gets no alert", () => {
    expect(
      desktopAlertOfChange("shop", { type: "task.failed", payload: { task, note: "tests fail" } }),
    ).toBeUndefined()
  })
})

describe("desktopAlertOfPermissionRequest", () => {
  test("shows the tool call the agent asks for", () => {
    const alert = desktopAlertOfPermissionRequest("shop", {
      id: PermissionRequestId.make("ask_01JZ0000000000000000000000"),
      project: ProjectId.make("prj_01JZ0000000000000000000000"),
      task,
      attempt: 1,
      toolCall: { toolKind: "execute", title: "Run bun test", subject: "bun test" },
      askedAt: DateTime.nowUnsafe(),
    })
    expect(alert).toEqual({ title: "shop: an agent asks to use a tool", body: "Run bun test" })
  })
})
