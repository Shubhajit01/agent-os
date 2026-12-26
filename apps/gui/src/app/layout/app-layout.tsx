import { useLocation, useNavigate } from "@solidjs/router"
import { type ParentProps, Show } from "solid-js"
import { DaemonNotices } from "@/features/notices/components/daemon-notices.tsx"
import { AddProjectDialog } from "@/features/projects/components/add-project-dialog.tsx"
import {
  AddProjectDialogOpeningContext,
  createAddProjectDialogOpening,
} from "@/lib/add-project-dialog-opening.ts"
import { AgentSpendingContext, createAgentSpending } from "@/lib/agent-spending.ts"
import { ComputerSetupContext, createComputerSetupWatch } from "@/lib/computer-setup.ts"
import { createDaemonChangeCount, DaemonChangeCountContext } from "@/lib/daemon-changes.ts"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { createPageFadesOfLinks } from "@/lib/fade-between-pages.ts"
import { createPageScrollingToTopOnNewPage } from "@/lib/page-scrolling.ts"
import { HOME_PATH, SETUP_PATH } from "@/lib/screen-paths.ts"
import { createSetupBeforeHome } from "@/lib/setup-before-home.ts"
import { AppSidebar } from "./app-sidebar.tsx"

/**
 * Every screen: the sidebar on the left, which stays in place, the page on the right, which
 * scrolls, the daemon's changes, the setup of this computer, the notices, and the "Add a project" dialog
 * that the sidebar, the empty pages and Setup open. Setup has the whole window, without the sidebar.
 */
export function AppLayout(props: ParentProps) {
  const daemon = useDaemonClient()
  const navigate = useNavigate()
  const location = useLocation()
  const changeCount = createDaemonChangeCount(daemon)
  const agentSpending = createAgentSpending()
  const computerSetup = createComputerSetupWatch(daemon)
  const goToSetup = () => navigate(SETUP_PATH)
  const addProjectDialog = createAddProjectDialogOpening(computerSetup, goToSetup)
  createSetupBeforeHome(daemon, computerSetup, goToSetup)
  createPageFadesOfLinks()
  const pageScrolling = createPageScrollingToTopOnNewPage()
  const isOnSetup = () => location.pathname === SETUP_PATH
  const showTheAddedProject = () => {
    addProjectDialog.hide()
    if (isOnSetup()) navigate(HOME_PATH)
  }
  return (
    <DaemonChangeCountContext value={changeCount}>
      <AgentSpendingContext value={agentSpending}>
        <ComputerSetupContext value={computerSetup}>
          <AddProjectDialogOpeningContext value={addProjectDialog}>
            <div class="flex h-screen overflow-hidden">
              <Show when={!isOnSetup()}>
                <AppSidebar />
              </Show>
              <div
                ref={pageScrolling.setPageArea}
                class="flex min-w-0 grow flex-col overflow-y-auto [view-transition-name:page]"
              >
                {props.children}
              </div>
            </div>
            <DaemonNotices />
            <AddProjectDialog
              open={addProjectDialog.isOpen()}
              onClose={() => addProjectDialog.hide()}
              onAdded={showTheAddedProject}
            />
          </AddProjectDialogOpeningContext>
        </ComputerSetupContext>
      </AgentSpendingContext>
    </DaemonChangeCountContext>
  )
}
