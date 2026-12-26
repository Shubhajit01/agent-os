import { describe, expect, test } from "bun:test"
import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"
import { opensAnotherPage, requirementPanelPath, taskGraphPath } from "./screen-paths.ts"

const project = "prj_1" as ProjectId
const requirement = "req_1" as RequirementId
const graph = taskGraphPath(project, requirement)
const taskOnTheGraph = taskGraphPath(project, requirement, "tsk_1" as TaskId)
const panel = requirementPanelPath(project, requirement)

describe("opensAnotherPage", () => {
  test("is true from one page to another", () => {
    expect(opensAnotherPage("/", "/tasks")).toBe(true)
    expect(opensAnotherPage("/requirements", "/")).toBe(true)
    expect(opensAnotherPage("/tasks", taskOnTheGraph)).toBe(true)
  })

  test("is false on the same page, also for another task on its graph", () => {
    expect(opensAnotherPage("/", "/")).toBe(false)
    expect(opensAnotherPage(graph, taskOnTheGraph)).toBe(false)
    expect(opensAnotherPage(taskOnTheGraph, `${graph}/tsk_2`)).toBe(false)
  })

  test("is false to and from a requirement's panel, which has its own motion", () => {
    expect(opensAnotherPage("/", panel)).toBe(false)
    expect(opensAnotherPage("/requirements", panel)).toBe(false)
    expect(opensAnotherPage(panel, "/")).toBe(false)
  })
})
