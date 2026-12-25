import type { ProjectSummary } from "@agent-os/protocol"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/**
 * The projects on this device, from the daemon. It loads again after each event of
 * `daemon.watch`, such as `ProjectListChanged`. Read it under `Loading`.
 */
export function createProjectList(): Accessor<ReadonlyArray<typeof ProjectSummary.Type>> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(daemon["project.list"]())
  })
}
