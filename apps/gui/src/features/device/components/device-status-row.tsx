import { Loading } from "solid-js"
import { IconButton } from "@/ui/button.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import { createDaemonStatus } from "../api/daemon-status.ts"
import { createLogDialogOpening } from "../stores/log-dialog-opening.ts"
import { DaemonLogDialog } from "./daemon-log-dialog.tsx"

/** One line at the bottom of the sidebar: this device's name, a dot for the daemon, and its logs. */
export function DeviceStatusRow() {
  const daemonStatus = createDaemonStatus()
  const logDialog = createLogDialogOpening()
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
      <div class="mt-2 flex min-h-10 items-center gap-3 border-t border-line px-3 pt-2 text-zinc-700">
        <SolarIcon name="laptop" />
        <span class="min-w-0 grow truncate" title={daemonStatus().deviceName}>
          {daemonStatus().deviceName}
        </span>
        <StatusDot tone="green" label="Agent OS running" />
        <IconButton label="Show logs" size="small" onClick={() => logDialog.show()}>
          <SolarIcon name="terminal" size={16} />
        </IconButton>
      </div>
      <DaemonLogDialog open={logDialog.isOpen()} onClose={() => logDialog.hide()} />
    </Loading>
  )
}
