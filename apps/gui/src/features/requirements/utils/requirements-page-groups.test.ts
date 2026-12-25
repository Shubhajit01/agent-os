import { describe, expect, test } from "bun:test"
import type {
  Discussion,
  ProjectId,
  Requirement,
  RequirementStatus,
  Task,
  TaskStatus,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import type { RequirementRow } from "./requirement-groups.ts"
import {
  groupRequirementsForPage,
  pageGroupOfRequirement,
  requirementTaskCount,
} from "./requirements-page-groups.ts"

const projectNamed = (id: string, name: string) =>
  ({ id, name, path: `/code/${name}`, status: "ok" }) as typeof ProjectSummary.Type

const shopApi = projectNamed("prj_1", "shop-api")
const blog = projectNamed("prj_2", "blog")

const rowWith = (
  status: RequirementStatus,
  options: {
    project?: typeof ProjectSummary.Type
    openQuestions?: number
    taskStatuses?: ReadonlyArray<TaskStatus>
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
  currentTasks: (options.taskStatuses ?? []).map((taskStatus) => ({ status: taskStatus }) as Task),
})

describe("pageGroupOfRequirement", () => {
  test("each status goes to the group of what happens next", () => {
    expect(pageGroupOfRequirement(rowWith("draft"))).toBe("Draft")
    expect(pageGroupOfRequirement(rowWith("locked"))).toBe("Locked")
    expect(pageGroupOfRequirement(rowWith("planned"))).toBe("OnTrack")
    expect(pageGroupOfRequirement(rowWith("done"))).toBe("Done")
    expect(pageGroupOfRequirement(rowWith("failed"))).toBe("WaitingForYou")
    expect(pageGroupOfRequirement(rowWith("blocked"))).toBe("WaitingForYou")
    expect(pageGroupOfRequirement(rowWith("replaced"))).toBeUndefined()
    expect(pageGroupOfRequirement(rowWith("cancelled"))).toBeUndefined()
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
      ["OnTrack", 1],
      ["Draft", 1],
      ["Locked", 0],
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

describe("requirementTaskCount", () => {
  test("counts done tasks, or says not planned", () => {
    expect(requirementTaskCount(rowWith("planned", { taskStatuses: ["done", "running"] }))).toBe(
      "1 of 2 done",
    )
    expect(requirementTaskCount(rowWith("locked"))).toBe("Not planned")
  })
})
