import { type ParentProps, Show } from "solid-js"
import { AddProjectDialog } from "@/features/projects/components/add-project-dialog.tsx"
import {
  AddProjectDialogOpeningContext,
  createAddProjectDialogOpening,
} from "@/lib/add-project-dialog-opening.ts"
import { createDaemonChangeCount, DaemonChangeCountContext } from "@/lib/daemon-changes.ts"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { AppSidebar } from "./app-sidebar.tsx"

/**
 * Every screen: the sidebar on the left, the page on the right, the daemon's changes, and the
 * "Add a project" dialog that the sidebar and the empty pages open.
 */
export function AppLayout(props: ParentProps) {
  const changeCount = createDaemonChangeCount(useDaemonClient())
  const addProjectDialog = createAddProjectDialogOpening()
  return (
    <DaemonChangeCountContext value={changeCount}>
      <AddProjectDialogOpeningContext value={addProjectDialog}>
        <div class="flex min-h-screen">
          <AppSidebar />
          {props.children}
        </div>
        <Show when={addProjectDialog.isOpen()}>
          <AddProjectDialog
            onClose={() => addProjectDialog.hide()}
            onAdded={() => addProjectDialog.hide()}
          />
        </Show>
      </AddProjectDialogOpeningContext>
    </DaemonChangeCountContext>
  )
}
