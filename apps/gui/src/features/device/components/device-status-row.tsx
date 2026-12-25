import { Loading } from "solid-js"
import { SolarIcon } from "../../../components/icons/icon-drawings.tsx"
import { createDaemonStatus } from "../api/daemon-status.ts"

/** One line at the bottom of the sidebar: this device's name and a dot for the daemon. */
export function DeviceStatusRow() {
  const daemonStatus = createDaemonStatus()
  return (
    <Loading fallback={<p class="px-3 text-zinc-500">Connecting</p>}>
      <p class="mt-2 flex min-h-10 items-center gap-3 border-t border-line px-3 pt-2 text-zinc-700">
        <SolarIcon name="laptop" />
        <span class="grow">{daemonStatus().deviceName}</span>
        <span class="size-2 rounded-full bg-running" role="img" aria-label="Daemon running" />
      </p>
    </Loading>
  )
}
