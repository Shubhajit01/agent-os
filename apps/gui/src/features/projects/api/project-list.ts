import type { ProjectSummary } from "@agent-os/protocol"
import { type Accessor, createMemo } from "solid-js"
import { askDaemon, useDaemonClient } from "../../../lib/daemon-client.ts"

/** The projects on this device, from the daemon. Read it under `Loading`. */
export function createProjectList(): Accessor<ReadonlyArray<typeof ProjectSummary.Type>> {
  const daemon = useDaemonClient()
  return createMemo(() => askDaemon(daemon["project.list"]()))
}
