import type { ParentProps } from "solid-js"
import { createDaemonChangeCount, DaemonChangeCountContext } from "@/lib/daemon-changes.ts"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { AppSidebar } from "./app-sidebar.tsx"

/** Every screen: the sidebar on the left, the page on the right, and the daemon's changes. */
export function AppLayout(props: ParentProps) {
  const changeCount = createDaemonChangeCount(useDaemonClient())
  return (
    <DaemonChangeCountContext value={changeCount}>
      <div class="flex min-h-screen">
        <AppSidebar />
        {props.children}
      </div>
    </DaemonChangeCountContext>
  )
}
