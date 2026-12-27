import { describe, expect, test } from "bun:test"
import type {
  Discussion,
  ProjectId,
  Requirement,
  RequirementId,
  RequirementStatus,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { DateTime } from "effect"
import type { RequirementRow } from "./requirement-groups.ts"
import type { RequirementPlanning } from "./requirement-planning.ts"
import {
  groupRequirementsOfProject,
  requirementsInOneList,
  tabGroupOfRequirement,
} from "./requirements-tab-groups.ts"

const projectNamed = (id: string, name: string) =>
  ({ id, name, path: `/code/${name}`, status: "ok" }) as typeof ProjectSummary.Type

const shopApi = projectNamed("prj_1", "shop-api")
const blog = projectNamed("prj_2", "blog")

const rowWith = (
  status: RequirementStatus,
  options: {
    project?: typeof ProjectSummary.Type
    openQuestions?: number
    planning?: RequirementPlanning
  } = {},
): RequirementRow => ({
  project: options.project ?? shopApi,
  requirement: {
    id: `req_${status}`,
    version: 1,
    text: "Export tasks as CSV",
    status,
  } as Requirement,
  openQuestions: Array.from({ length: options.openQuestions ?? 0 }, () => ({}) as Discussion),
  planning: options.planning ?? { _tag: "NotPlanned" },
  projectIsPaused: false,
  currentTasks: [],
})

describe("tabGroupOfRequirement", () => {
  test("each status goes to the group of what happens next", () => {
    expect(tabGroupOfRequirement(rowWith("draft"))).toBe("Draft")
    expect(tabGroupOfRequirement(rowWith("planned"))).toBe("Building")
    expect(tabGroupOfRequirement(rowWith("done"))).toBe("Done")
    expect(tabGroupOfRequirement(rowWith("failed"))).toBe("WaitingForYou")
    expect(tabGroupOfRequirement(rowWith("blocked"))).toBe("WaitingForYou")
    expect(tabGroupOfRequirement(rowWith("replaced"))).toBeUndefined()
    expect(tabGroupOfRequirement(rowWith("cancelled"))).toBeUndefined()
    expect(tabGroupOfRequirement(rowWith("discarded"))).toBeUndefined()
  })

  test("a locked requirement waits for the user only when no plan runs", () => {
    const groupOfLocked = (planning: RequirementPlanning) =>
      tabGroupOfRequirement(rowWith("locked", { planning }))
    const requirement = "req_locked" as RequirementId
    const since = DateTime.makeUnsafe(0)
    expect(groupOfLocked({ _tag: "AgentPlans", requirement, since })).toBe("BeingPlanned")
    expect(groupOfLocked({ _tag: "AnotherRequirementIsPlanned", otherRequirement: "REQ-2" })).toBe(
      "BeingPlanned",
    )
    expect(groupOfLocked({ _tag: "NotPlanned" })).toBe("WaitingForYou")
    expect(
      groupOfLocked({ _tag: "PlanningFailed", requirement, errorCode: "Defect", message: "" }),
    ).toBe("WaitingForYou")
  })

  test("an open question puts any shown requirement in WaitingForYou", () => {
    expect(tabGroupOfRequirement(rowWith("draft", { openQuestions: 1 }))).toBe("WaitingForYou")
    expect(tabGroupOfRequirement(rowWith("planned", { openQuestions: 2 }))).toBe("WaitingForYou")
  })
})

describe("groupRequirementsOfProject", () => {
  const rows = [rowWith("draft"), rowWith("planned", { project: blog }), rowWith("done")]

  test("every group in order, empty ones too", () => {
    const groups = groupRequirementsOfProject(rows, "prj_1" as ProjectId)
    expect(groups.map((group) => [group.name, group.rows.length])).toEqual([
      ["WaitingForYou", 0],
      ["Building", 0],
      ["Draft", 1],
      ["BeingPlanned", 0],
      ["Done", 1],
    ])
  })

  test("one project: only its rows", () => {
    const groups = groupRequirementsOfProject(rows, "prj_2" as ProjectId)
    expect(groups.flatMap((group) => group.rows.map((row) => row.project.name))).toEqual(["blog"])
  })
})

describe("requirementsInOneList", () => {
  test("one project's rows in the order of the groups, with no group names", () => {
    const rows = [
      rowWith("done"),
      rowWith("draft"),
      rowWith("failed"),
      rowWith("draft", { project: blog }),
    ]
    const list = requirementsInOneList(rows, "prj_1" as ProjectId)
    expect(list.map((row) => row.requirement.status)).toEqual(["failed", "draft", "done"])
  })
})
