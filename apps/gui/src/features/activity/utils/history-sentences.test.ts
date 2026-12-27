import { describe, expect, test } from "bun:test"
import type {
  Change,
  HistoryEntry,
  ProjectId,
  RequirementId,
  TaskId,
  UserId,
} from "@agent-os/domain"
import { DateTime } from "effect"
import {
  isShownInActivity,
  type ProjectNames,
  sentenceOfHistoryEntry,
} from "./history-sentences.ts"

const P = "prj_1" as ProjectId
const R = "req_1" as RequirementId
const T = "tsk_1" as TaskId

const names: ProjectNames = {
  project: P,
  requirementNumber: (id) => (id === R ? "REQ-3" : id),
  requirementNumberAndName: (id) => (id === R ? "REQ-3 Export tasks as CSV" : id),
  taskNumberAndTitle: (id) => (id === T ? "TASK-12 Add the export API" : id),
  requirementOfTask: (id) => (id === T ? R : undefined),
  requirementOfDiscussion: () => R,
}

const entryOf = (
  change: Change,
  actor: HistoryEntry["actor"] = { kind: "daemon", id: "dmn_1" as never },
) =>
  ({ subject: R, at: DateTime.makeUnsafe("2026-12-25T13:38:00Z"), actor, change }) as HistoryEntry

describe("sentenceOfHistoryEntry", () => {
  test("a question names its requirement and links to its panel", () => {
    const sentence = sentenceOfHistoryEntry(
      entryOf({
        type: "discussion.opened",
        payload: {
          discussion: "dsc_1" as never,
          requirement: R,
          question: "Keep the file?",
          blocks: [],
        },
      }),
      names,
    )
    expect(sentence).toEqual({
      title: "The agent asked a question on REQ-3 Export tasks as CSV",
      detail: "Keep the file?",
      link: `/projects/${P}/requirements/${R}`,
    })
  })

  test("a task change names the task and links to it on its graph", () => {
    expect(
      sentenceOfHistoryEntry(
        entryOf({ type: "pr.linked", payload: { task: T, pr: 40, url: "u" } }),
        names,
      ),
    ).toEqual({
      title: "TASK-12 Add the export API opened PR #40",
      link: `/projects/${P}/tasks/${R}/${T}`,
    })
  })

  test("a lock names the requirement", () => {
    const sentence = sentenceOfHistoryEntry(
      entryOf(
        { type: "requirement.locked", payload: { requirement: R } },
        {
          kind: "user",
          id: "usr_1" as UserId,
        },
      ),
      names,
    )
    expect(sentence.title).toBe("REQ-3 Export tasks as CSV was locked")
  })

  test("chat messages and plan edges are left out", () => {
    expect(
      isShownInActivity(entryOf({ type: "task.edge.added", payload: { from: T, to: T } })),
    ).toBe(false)
    expect(isShownInActivity(entryOf({ type: "task.discarded", payload: { task: T } }))).toBe(true)
  })
})
