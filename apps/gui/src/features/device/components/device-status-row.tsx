import { Loading } from "solid-js"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import { createDaemonStatus } from "../api/daemon-status.ts"

/** One line at the bottom of the sidebar: this device's name and a dot for the daemon. */
export function DeviceStatusRow() {
  const daemonStatus = createDaemonStatus()
  return (
    <Loading
      fallback={
        <LoadingPlaceholder
          label="Connecting"
          class="mt-2 flex min-h-10 items-center gap-3 border-t border-line px-3 pt-2"
        >
          <Skeleton class="size-5" />
          <Skeleton class="h-4 grow" />
        </LoadingPlaceholder>
      }
    >
      <p class="mt-2 flex min-h-10 items-center gap-3 border-t border-line px-3 pt-2 text-zinc-700">
        <SolarIcon name="laptop" />
        <span class="min-w-0 grow truncate" title={daemonStatus().deviceName}>
          {daemonStatus().deviceName}
        </span>
        <StatusDot tone="green" label="Agent OS running" />
      </p>
    </Loading>
  )
}
