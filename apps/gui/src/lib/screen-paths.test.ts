import { describe, expect, test } from "bun:test"
import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"
import {
  fadesToNextPage,
  projectHomeRequirementPanelPath,
  projectOfPath,
  projectPath,
  projectRequirementPanelPath,
  projectTabPath,
  taskGraphPath,
} from "./screen-paths.ts"

const project = "prj_1" as ProjectId
const requirement = "req_1" as RequirementId
const graph = taskGraphPath(project, requirement)
const taskOnTheGraph = taskGraphPath(project, requirement, "tsk_1" as TaskId)
const panel = projectRequirementPanelPath(project, requirement)
const panelOverHome = projectHomeRequirementPanelPath(project, requirement)
const homeTab = projectTabPath(project, "home")
const requirementsTab = projectTabPath(project, "requirements")
const tasksTab = projectTabPath(project, "tasks")

describe("screen paths", () => {
  test("put a requirement's panel and a task's graph under their project's tabs", () => {
    expect(panel).toBe("/projects/prj_1/requirements/req_1")
    expect(panelOverHome).toBe("/projects/prj_1/home/req_1")
    expect(taskOnTheGraph).toBe("/projects/prj_1/tasks/req_1/tsk_1")
  })
})

describe("projectOfPath", () => {
  test("is the project of its page, its tabs and what opens from them", () => {
    for (const path of [projectPath(project), homeTab, panel, taskOnTheGraph]) {
      expect(projectOfPath(path)).toBe(project)
    }
  })

  test("is nothing on a page of all projects", () => {
    expect(projectOfPath("/settings")).toBeUndefined()
  })
})

describe("fadesToNextPage", () => {
  test("is true from one page to another, also to another project and from a tab to a graph", () => {
    expect(fadesToNextPage("/", tasksTab)).toBe(true)
    expect(fadesToNextPage(tasksTab, "/settings")).toBe(true)
    expect(fadesToNextPage(tasksTab, projectTabPath("prj_2" as ProjectId, "tasks"))).toBe(true)
    expect(fadesToNextPage(tasksTab, taskOnTheGraph)).toBe(true)
  })

  test("is false between the tabs of one project", () => {
    expect(fadesToNextPage(requirementsTab, tasksTab)).toBe(false)
    expect(fadesToNextPage(projectPath(project), tasksTab)).toBe(false)
  })

  test("is false on the same page, also for another task on its graph", () => {
    expect(fadesToNextPage("/", "/")).toBe(false)
    expect(fadesToNextPage(graph, taskOnTheGraph)).toBe(false)
    expect(fadesToNextPage(taskOnTheGraph, `${graph}/tsk_2`)).toBe(false)
  })

  test("is false to and from a requirement's panel, which has its own motion", () => {
    expect(fadesToNextPage(homeTab, panelOverHome)).toBe(false)
    expect(fadesToNextPage(panelOverHome, homeTab)).toBe(false)
    expect(fadesToNextPage(requirementsTab, panel)).toBe(false)
    expect(fadesToNextPage(panel, requirementsTab)).toBe(false)
  })
})
