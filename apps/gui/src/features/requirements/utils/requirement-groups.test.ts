import { describe, expect, test } from "bun:test"
import type { Discussion, Requirement, RequirementStatus, Task, TaskStatus } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import fc from "fast-check"
import { currentTasksOfRequirement } from "@/lib/requirement-tasks.ts"
import {
  greetingForHour,
  groupRequirements,
  homeSummary,
  type RequirementRow,
  requirementNote,
  requirementProgress,
} from "./requirement-groups.ts"

const project = {
  id: "prj_1",
  name: "shop-api",
  path: "/code/shop-api",
  status: "ok",
} as typeof ProjectSummary.Type

const requirementWith = (status: RequirementStatus, id = "req_1"): Requirement =>
  ({ id, version: 1, text: "Export tasks as CSV", status }) as Requirement

const taskWith = (status: TaskStatus, requirementId = "req_1", requirementVersion = 1): Task =>
  ({
    id: `tsk_${Math.random()}`,
    requirementId,
    requirementVersion,
    status,
    spec: { title: "Export" },
  }) as unknown as Task

const question = { id: "dsc_1", question: "Keep the partial file?" } as Discussion

const rowWith = (
  status: RequirementStatus,
  extra: Partial<Omit<RequirementRow, "requirement">> = {},
): RequirementRow => ({
  project,
  requirement: requirementWith(status),
  openQuestions: [],
  planning: { _tag: "NotPlanned" },
  projectIsPaused: false,
  currentTasks: [],
  ...extra,
})

const STATUSES: ReadonlyArray<RequirementStatus> = [
  "draft",
  "blocked",
  "locked",
  "planned",
  "done",
  "failed",
  "replaced",
  "cancelled",
  "discarded",
]

describe("groupRequirements", () => {
  test("a question, a failure or a plan to approve waits for you; done is its own group; final ones are hidden", () => {
    const groups = groupRequirements([
      rowWith("planned", { openQuestions: [question] }),
      rowWith("failed"),
      rowWith("waiting_for_approval"),
      rowWith("draft"),
      rowWith("done"),
      rowWith("replaced"),
      rowWith("cancelled"),
      rowWith("discarded"),
    ])
    expect(
      groups.map((group) => [group.name, group.rows.map((row) => row.requirement.status)]),
    ).toEqual([
      ["WaitingForYou", ["planned", "failed", "waiting_for_approval"]],
      ["OnTrack", ["draft"]],
      ["Done", ["done"]],
    ])
  })

  test("each shown requirement is in exactly one group", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom(...STATUSES), fc.boolean())), (cases) => {
        const rows = cases.map(([status, asks]) =>
          rowWith(status, { openQuestions: asks ? [question] : [] }),
        )
        const shown = groupRequirements(rows).flatMap((group) => group.rows)
        const hidden = rows.filter((row) =>
          ["replaced", "cancelled", "discarded"].includes(row.requirement.status),
        )
        expect(shown.length + hidden.length).toBe(rows.length)
        expect(new Set(shown).size).toBe(shown.length)
      }),
    )
  })
})

describe("requirementNote and requirementProgress", () => {
  test("they count only the current version's tasks, without discarded ones", () => {
    const requirement = requirementWith("planned")
    const row = rowWith("planned", {
      currentTasks: currentTasksOfRequirement(requirement, [
        taskWith("done"),
        taskWith("running"),
        taskWith("discarded"),
        taskWith("done", "req_1", 0),
        taskWith("done", "req_other"),
      ]),
    })
    expect(requirementNote(row)).toBe("An agent works on “Export”.")
    expect(requirementProgress(row)).toBe("1 of 2 tasks done")
  })

  test("a draft says whether it can be locked; a requirement with no tasks is not planned yet", () => {
    const ready = rowWith("draft")
    const readyToLock: RequirementRow = {
      ...ready,
      requirement: {
        ...ready.requirement,
        structured: { goal: "g", acceptanceCriteria: [], constraints: [], outOfScope: [] },
      } as Requirement,
    }
    expect([requirementNote(ready), requirementNote(readyToLock)]).toEqual([
      "Draft, in a chat with the agent",
      "Draft, ready to lock",
    ])
    expect(requirementProgress(ready)).toBe("Not planned yet")
  })
})

describe("homeSummary and greetingForHour", () => {
  test("the summary counts the questions and the requirements on track", () => {
    expect(homeSummary([rowWith("draft"), rowWith("planned", { openQuestions: [question] })])).toBe(
      "1 thing needs you. 1 requirement is moving.",
    )
    expect(homeSummary([rowWith("done")])).toBe("Nothing needs you.")
    expect(homeSummary([rowWith("failed")])).toBe("1 thing needs you.")
  })

  test("the greeting follows the hour", () => {
    expect([0, 11, 12, 17, 18, 23].map(greetingForHour)).toEqual([
      "Good morning",
      "Good morning",
      "Good afternoon",
      "Good afternoon",
      "Good evening",
      "Good evening",
    ])
  })
})
