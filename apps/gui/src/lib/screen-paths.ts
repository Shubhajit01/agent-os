import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"

export const HOME_PATH = "/"

/** The setup of this computer. It takes the whole window, without the sidebar. */
export const SETUP_PATH = "/setup"

export const SETTINGS_PATH = "/settings"

export const SPENDING_PATH = "/spending"

/** The tabs of a project's page, in the order they show. */
export const PROJECT_TABS = ["requirements", "tasks", "activity", "permissions"] as const

export type ProjectTab = (typeof PROJECT_TABS)[number]

/** The address of a project's page. It opens the first tab, Requirements. */
export const projectPath = (project: ProjectId) => `/projects/${project}`

/** The address of one tab of a project's page. */
export const projectTabPath = (project: ProjectId, tab: ProjectTab) =>
  `${projectPath(project)}/${tab}`

/** The address of a requirement's panel over Home, where Home's rows and chat box open it. */
export const homeRequirementPanelPath = (project: ProjectId, requirement: RequirementId) =>
  `/requirements/${project}/${requirement}`

/** The address of a requirement's panel, over its project's Requirements tab. */
export const projectRequirementPanelPath = (project: ProjectId, requirement: RequirementId) =>
  `${projectTabPath(project, "requirements")}/${requirement}`

/** The address of a task on its requirement's graph; with no task, the graph alone. */
export const taskGraphPath = (project: ProjectId, requirement: RequirementId, task?: TaskId) => {
  const graph = `${projectTabPath(project, "tasks")}/${requirement}`
  return task === undefined ? graph : `${graph}/${task}`
}

const isRequirementPanelPath = (path: string) =>
  /^\/requirements\/./.test(path) || /^\/projects\/[^/]+\/requirements\/./.test(path)

/** A task's address is on the page of its requirement's graph. */
const pathOfWholePage = (path: string) =>
  path.replace(/^(\/projects\/[^/]+\/tasks\/[^/]+)\/.*$/, "$1")

/**
 * Whether the user goes to another page. A requirement's panel is not a page: it opens over Home
 * or over its project's Requirements tab as a dialog. A task on the graph that is open already is not one either.
 */
export const opensAnotherPage = (fromPath: string, toPath: string) =>
  !isRequirementPanelPath(fromPath) &&
  !isRequirementPanelPath(toPath) &&
  pathOfWholePage(fromPath) !== pathOfWholePage(toPath)
