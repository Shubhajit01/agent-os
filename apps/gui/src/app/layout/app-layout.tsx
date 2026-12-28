import type { ProjectId } from "@agent-os/domain"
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
import { useKeptAnswers } from "@/lib/kept-answers.ts"
import { createPageScrollingToTopOnNewPage } from "@/lib/page-scrolling.ts"
import { projectTabPath, SETUP_PATH } from "@/lib/screen-paths.ts"
import { createSetupAtTheStart } from "@/lib/setup-at-the-start.ts"
import { RowDetailsTipBubble } from "@/ui/details-tip.tsx"
import {
  createAgentModelPreloadAtTheStart,
  createGraphCodePreloadWhenIdle,
  createPagesReadyBeforeThePress,
} from "../preloads.ts"
import { AppSidebar } from "./app-sidebar.tsx"

/**
 * Every screen: the sidebar on the left, which stays in place, the page on the right, which
 * scrolls under its `PageTop`, the daemon's changes, the setup of this computer, the notices, and the "Add a project" dialog
 * that the sidebar, the empty pages and Setup open. Setup has the whole window, without the sidebar.
 */
export function AppLayout(props: ParentProps) {
  const daemon = useDaemonClient()
  const navigate = useNavigate()
  const location = useLocation()
  const changeCount = createDaemonChangeCount(daemon, useKeptAnswers())
  const agentSpending = createAgentSpending()
  const computerSetup = createComputerSetupWatch(daemon)
  const goToSetup = () => navigate(SETUP_PATH)
  const addProjectDialog = createAddProjectDialogOpening(computerSetup, goToSetup)
  createSetupAtTheStart(daemon, computerSetup, goToSetup)
  createAgentModelPreloadAtTheStart()
  createGraphCodePreloadWhenIdle()
  createPagesReadyBeforeThePress()
  createPageFadesOfLinks()
  const pageScrolling = createPageScrollingToTopOnNewPage()
  const isOnSetup = () => location.pathname === SETUP_PATH
  const openTheAddedProject = (project: ProjectId) => {
    addProjectDialog.hide()
    navigate(projectTabPath(project, "home"))
  }
  return (
    <DaemonChangeCountContext value={changeCount}>
      <AgentSpendingContext value={agentSpending}>
        <ComputerSetupContext value={computerSetup}>
          <AddProjectDialogOpeningContext value={addProjectDialog}>
            <RowDetailsTipBubble />
            <div class="flex h-screen overflow-hidden">
              <Show when={!isOnSetup()}>
                <AppSidebar />
              </Show>
              <div
                ref={pageScrolling.setPageArea}
                class="flex min-w-0 grow flex-col scroll-pt-28 overflow-y-auto [view-transition-name:page]"
              >
                {props.children}
              </div>
            </div>
            <DaemonNotices />
            <AddProjectDialog
              open={addProjectDialog.isOpen()}
              onClose={() => addProjectDialog.hide()}
              onAdded={openTheAddedProject}
            />
          </AddProjectDialogOpeningContext>
        </ComputerSetupContext>
      </AgentSpendingContext>
    </DaemonChangeCountContext>
  )
}
