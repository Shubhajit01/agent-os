import { describe, expect, test } from "bun:test"
import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"
import {
  opensAnotherPage,
  projectHomeRequirementPanelPath,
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

describe("opensAnotherPage", () => {
  test("is true from one page to another, also from one tab of a project to another", () => {
    expect(opensAnotherPage("/", tasksTab)).toBe(true)
    expect(opensAnotherPage(requirementsTab, tasksTab)).toBe(true)
    expect(opensAnotherPage(tasksTab, taskOnTheGraph)).toBe(true)
  })

  test("is false on the same page, also for another task on its graph", () => {
    expect(opensAnotherPage("/", "/")).toBe(false)
    expect(opensAnotherPage(graph, taskOnTheGraph)).toBe(false)
    expect(opensAnotherPage(taskOnTheGraph, `${graph}/tsk_2`)).toBe(false)
  })

  test("is false to and from a requirement's panel, which has its own motion", () => {
    expect(opensAnotherPage(homeTab, panelOverHome)).toBe(false)
    expect(opensAnotherPage(panelOverHome, homeTab)).toBe(false)
    expect(opensAnotherPage(requirementsTab, panel)).toBe(false)
    expect(opensAnotherPage(panel, requirementsTab)).toBe(false)
  })
})
