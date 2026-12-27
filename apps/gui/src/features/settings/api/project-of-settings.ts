import type { ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/**
 * The project that a project's Settings tab shows, or `undefined` when it is not in Agent OS. It
 * asks only for `project.list`, again after each event of `daemon.watch` and after the tab's own
 * changes (`reloadCount`). Read it under `Loading`.
 */
export function createProjectOfSettings(
  project: ProjectId,
  reloadCount: Accessor<number>,
): Accessor<typeof ProjectSummary.Type | undefined> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    reloadCount()
    return askDaemon(
      daemon["project.list"]().pipe(
        Effect.map((projects) => projects.find((shown) => shown.id === project)),
      ),
    )
  })
}
