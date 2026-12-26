import type { ParentProps } from "solid-js"
import { AddProjectDialog } from "@/features/projects/components/add-project-dialog.tsx"
import {
  AddProjectDialogOpeningContext,
  createAddProjectDialogOpening,
} from "@/lib/add-project-dialog-opening.ts"
import { createDaemonChangeCount, DaemonChangeCountContext } from "@/lib/daemon-changes.ts"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { createFadeBetweenPages } from "@/lib/fade-between-pages.ts"
import { createPageScrollingToTopOnNewPage } from "@/lib/page-scrolling.ts"
import { AppSidebar } from "./app-sidebar.tsx"

/**
 * Every screen: the sidebar on the left, which stays in place, the page on the right, which
 * scrolls, the daemon's changes, and the "Add a project" dialog that the sidebar and the empty
 * pages open.
 */
export function AppLayout(props: ParentProps) {
  const changeCount = createDaemonChangeCount(useDaemonClient())
  const addProjectDialog = createAddProjectDialogOpening()
  createFadeBetweenPages()
  const pageScrolling = createPageScrollingToTopOnNewPage()
  return (
    <DaemonChangeCountContext value={changeCount}>
      <AddProjectDialogOpeningContext value={addProjectDialog}>
        <div class="flex h-screen overflow-hidden">
          <AppSidebar />
          <div
            ref={pageScrolling.setPageArea}
            class="flex min-w-0 grow flex-col overflow-y-auto [view-transition-name:page]"
          >
            {props.children}
          </div>
        </div>
        <AddProjectDialog
          open={addProjectDialog.isOpen()}
          onClose={() => addProjectDialog.hide()}
          onAdded={() => addProjectDialog.hide()}
        />
      </AddProjectDialogOpeningContext>
    </DaemonChangeCountContext>
  )
}
