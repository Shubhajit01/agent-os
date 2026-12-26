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
import { groupRequirementsForPage, pageGroupOfRequirement } from "./requirements-page-groups.ts"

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

describe("pageGroupOfRequirement", () => {
  test("each status goes to the group of what happens next", () => {
    expect(pageGroupOfRequirement(rowWith("draft"))).toBe("Draft")
    expect(pageGroupOfRequirement(rowWith("planned"))).toBe("Building")
    expect(pageGroupOfRequirement(rowWith("done"))).toBe("Done")
    expect(pageGroupOfRequirement(rowWith("failed"))).toBe("WaitingForYou")
    expect(pageGroupOfRequirement(rowWith("blocked"))).toBe("WaitingForYou")
    expect(pageGroupOfRequirement(rowWith("replaced"))).toBeUndefined()
    expect(pageGroupOfRequirement(rowWith("cancelled"))).toBeUndefined()
    expect(pageGroupOfRequirement(rowWith("discarded"))).toBeUndefined()
  })

  test("a locked requirement waits for the user only when no plan runs", () => {
    const groupOfLocked = (planning: RequirementPlanning) =>
      pageGroupOfRequirement(rowWith("locked", { planning }))
    const requirement = "req_locked" as RequirementId
    const since = DateTime.makeUnsafe(0)
    expect(groupOfLocked({ _tag: "AgentPlans", requirement, since })).toBe("BeingPlanned")
    expect(groupOfLocked({ _tag: "AnotherRequirementIsPlanned", otherName: "CSV" })).toBe(
      "BeingPlanned",
    )
    expect(groupOfLocked({ _tag: "NotPlanned" })).toBe("WaitingForYou")
    expect(
      groupOfLocked({ _tag: "PlanningFailed", requirement, errorCode: "Defect", message: "" }),
    ).toBe("WaitingForYou")
  })

  test("an open question puts any shown requirement in WaitingForYou", () => {
    expect(pageGroupOfRequirement(rowWith("draft", { openQuestions: 1 }))).toBe("WaitingForYou")
    expect(pageGroupOfRequirement(rowWith("planned", { openQuestions: 2 }))).toBe("WaitingForYou")
  })
})

describe("groupRequirementsForPage", () => {
  const rows = [rowWith("draft"), rowWith("planned", { project: blog }), rowWith("done")]

  test("all projects: every group in order, empty ones too", () => {
    const groups = groupRequirementsForPage(rows, { _tag: "AllProjects" })
    expect(groups.map((group) => [group.name, group.rows.length])).toEqual([
      ["WaitingForYou", 0],
      ["Building", 1],
      ["Draft", 1],
      ["BeingPlanned", 0],
      ["Done", 1],
    ])
  })

  test("one project: only its rows", () => {
    const groups = groupRequirementsForPage(rows, {
      _tag: "OneProject",
      project: "prj_2" as ProjectId,
    })
    expect(groups.flatMap((group) => group.rows.map((row) => row.project.name))).toEqual(["blog"])
  })
})
