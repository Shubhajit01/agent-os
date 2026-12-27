import type { ProjectCommandsState, ProjectId } from "@agent-os/domain"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"

export const projectCommandsQuestion = (
  project: ProjectId,
): DaemonQuestion<ProjectCommandsState> => ({
  key: `commands of ${project}`,
  ask: (daemon) => daemon["project.commands"]({ project }),
})

/**
 * What the daemon found or the user confirmed as install and check commands of a project. It loads
 * again after each event of `daemon.watch` and after the tab's own changes (`reloadCount`), since
 * confirming sends no event. Read it under `Loading`.
 */
export function createProjectCommands(
  project: ProjectId,
  reloadCount: Accessor<number>,
): Accessor<ProjectCommandsState> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    reloadCount()
    return projectCommandsQuestion(project)
  })
}
