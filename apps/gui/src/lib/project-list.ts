import type { ProjectSummary } from "@agent-os/protocol"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "./daemon-changes.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "./kept-answers.ts"

/** Not kept: the start page and the project page decide from it where the user goes. */
export const projectListQuestion: DaemonQuestion<ReadonlyArray<typeof ProjectSummary.Type>> = {
  key: "projects",
  ask: (daemon) => daemon["project.list"](),
  isWorthKeeping: () => false,
}

/**
 * The projects on this device, from the daemon. It loads again after each event of
 * `daemon.watch`, such as `ProjectListChanged`. Read it under `Loading`.
 */
export function createProjectList(): Accessor<ReadonlyArray<typeof ProjectSummary.Type>> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return projectListQuestion
  })
}
