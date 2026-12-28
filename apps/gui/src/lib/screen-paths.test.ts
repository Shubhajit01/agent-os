import { describe, expect, test } from "bun:test"
import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"
import {
  projectHomeRequirementPanelPath,
  projectOfPath,
  projectPath,
  projectRequirementPanelPath,
  projectTabPath,
  taskGraphPath,
} from "./screen-paths.ts"

const project = "prj_1" as ProjectId
const requirement = "req_1" as RequirementId
const taskOnTheGraph = taskGraphPath(project, requirement, "tsk_1" as TaskId)
const panel = projectRequirementPanelPath(project, requirement)
const panelOverHome = projectHomeRequirementPanelPath(project, requirement)
const homeTab = projectTabPath(project, "home")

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
