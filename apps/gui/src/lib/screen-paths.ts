import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"

/**
 * Where the app opens: the first project's Home, or with no project the first step to one. There is
 * no Home of all projects: each project has its own.
 */
export const START_PATH = "/"

/** The setup of this computer. It takes the whole window, without the sidebar. */
export const SETUP_PATH = "/setup"

export const SETTINGS_PATH = "/settings"

export const USAGE_PATH = "/usage"

/** The tabs of a project's page, in the order they show. */
export const PROJECT_TABS = [
  "home",
  "requirements",
  "tasks",
  "activity",
  "permissions",
  "settings",
] as const

export type ProjectTab = (typeof PROJECT_TABS)[number]

/** The address of a project's page. It shows the first tab, Home. */
export const projectPath = (project: ProjectId) => `/projects/${project}`

/** The address of one tab of a project's page. */
export const projectTabPath = (project: ProjectId, tab: ProjectTab) =>
  `${projectPath(project)}/${tab}`

/** The address of a requirement's panel over its project's Home, where Home's rows and chat box open it. */
export const projectHomeRequirementPanelPath = (project: ProjectId, requirement: RequirementId) =>
  `${projectTabPath(project, "home")}/${requirement}`

/** The address of a requirement's panel, over its project's Requirements tab. */
export const projectRequirementPanelPath = (project: ProjectId, requirement: RequirementId) =>
  `${projectTabPath(project, "requirements")}/${requirement}`

/** The address of a task on its requirement's graph; with no task, the graph alone. */
export const taskGraphPath = (project: ProjectId, requirement: RequirementId, task?: TaskId) => {
  const graph = `${projectTabPath(project, "tasks")}/${requirement}`
  return task === undefined ? graph : `${graph}/${task}`
}

/** The project whose page `path` is on. */
export const projectOfPath = (path: string): ProjectId | undefined =>
  path.match(/^\/projects\/([^/]+)/)?.[1] as ProjectId | undefined

const isRequirementPanelPath = (path: string) =>
  /^\/projects\/[^/]+\/(home|requirements)\/./.test(path)

/** A task's address is on the page of its requirement's graph. */
const pathOfWholePage = (path: string) =>
  path.replace(/^(\/projects\/[^/]+\/tasks\/[^/]+)\/.*$/, "$1")

const isProjectTabPath = (path: string) => /^\/projects\/[^/]+(\/[^/]+)?\/?$/.test(path)

const areTabsOfOneProject = (fromPath: string, toPath: string) =>
  isProjectTabPath(fromPath) &&
  isProjectTabPath(toPath) &&
  projectOfPath(fromPath) === projectOfPath(toPath)

/**
 * Whether the user goes to another page. The tabs of one project are one page. A requirement's panel is not a page: it opens over its
 * project's Home or Requirements tab as a dialog. A task on the graph that is open already is not one either.
 */
export const opensAnotherPage = (fromPath: string, toPath: string) =>
  !isRequirementPanelPath(fromPath) &&
  !isRequirementPanelPath(toPath) &&
  !areTabsOfOneProject(fromPath, toPath) &&
  pathOfWholePage(fromPath) !== pathOfWholePage(toPath)
