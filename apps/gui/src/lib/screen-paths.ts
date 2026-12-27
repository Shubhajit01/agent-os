import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"

export const HOME_PATH = "/"

/** The setup of this computer. It takes the whole window, without the sidebar. */
export const SETUP_PATH = "/setup"

export const TASKS_PATH = "/tasks"

/** The address of a requirement's panel. */
export const requirementPanelPath = (project: ProjectId, requirement: RequirementId) =>
  `/requirements/${project}/${requirement}`

/** The address of a task on its requirement's graph; with no task, the graph alone. */
export const taskGraphPath = (project: ProjectId, requirement: RequirementId, task?: TaskId) =>
  task === undefined
    ? `${TASKS_PATH}/${project}/${requirement}`
    : `${TASKS_PATH}/${project}/${requirement}/${task}`

const isRequirementPanelPath = (path: string) => /^\/requirements\/./.test(path)

/** A task's address is on the page of its requirement's graph. */
const pathOfWholePage = (path: string) => path.replace(/^(\/tasks\/[^/]+\/[^/]+)\/.*$/, "$1")

/**
 * Whether the user goes to another page. A requirement's panel is not a page: it opens over Home as
 * a dialog. A task on the graph that is open already is not one either.
 */
export const opensAnotherPage = (fromPath: string, toPath: string) =>
  !isRequirementPanelPath(fromPath) &&
  !isRequirementPanelPath(toPath) &&
  pathOfWholePage(fromPath) !== pathOfWholePage(toPath)
