import type { DaemonStatus } from "@agent-os/protocol"
import { type Accessor, createMemo } from "solid-js"
import { askDaemon, useDaemonClient } from "../../../lib/daemon-client.ts"

/** The daemon's status (device name, version), from the daemon. Read it under `Loading`. */
export function createDaemonStatus(): Accessor<DaemonStatus> {
  const daemon = useDaemonClient()
  return createMemo(() => askDaemon(daemon["daemon.status"]()))
}
