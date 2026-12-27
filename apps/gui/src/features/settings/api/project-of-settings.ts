import type { ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"

export const projectOfSettingsQuestion = (
  project: ProjectId,
): DaemonQuestion<typeof ProjectSummary.Type | undefined> => ({
  key: `settings of ${project}`,
  ask: (daemon) =>
    Effect.map(daemon["project.list"](), (projects) =>
      projects.find((shown) => shown.id === project),
    ),
})

/**
 * The project that a project's Settings tab shows, or `undefined` when it is not in Agent OS. It
 * asks only for `project.list`, again after each event of `daemon.watch` and after the tab's own
 * changes (`reloadCount`). Read it under `Loading`.
 */
export function createProjectOfSettings(
  project: ProjectId,
  reloadCount: Accessor<number>,
): Accessor<typeof ProjectSummary.Type | undefined> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    reloadCount()
    return projectOfSettingsQuestion(project)
  })
}
