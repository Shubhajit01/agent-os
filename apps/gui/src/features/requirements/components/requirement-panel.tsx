import type { ProjectId, RequirementId, RequirementStatus } from "@agent-os/domain"
import { Loading, onSettled } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { Dialog, DialogCloseButton, DialogTitle } from "@/ui/dialog.tsx"
import { createRequirementPanelData } from "../api/requirement-panel-data.ts"
import { createLockAndPlan } from "../stores/lock-and-plan.ts"
import { createPlanApproval } from "../stores/plan-approval.ts"
import { createRequirementChat } from "../stores/requirement-chat.ts"
import { RequirementChatColumn } from "./requirement-chat-column.tsx"
import { StructuredFormAside } from "./structured-form-aside.tsx"

const STATUS_LABEL: Partial<Record<RequirementStatus, string>> = {
  draft: "Draft · refining",
  locked: "Locked",
  waiting_for_approval: "Plan waits for you",
  planned: "Planned",
}

/**
 * One requirement over Home: the chat with the agent on the left, the structured form and
 * "Lock and plan" on the right.
 */
export function RequirementPanel(props: {
  project: ProjectId
  requirement: RequirementId
  /** The text the user wrote in Home's chat box: the panel sends it as the first message. */
  firstMessage: string | undefined
  onFirstMessageSent: () => void
  onClose: () => void
}) {
  const panelData = createRequirementPanelData(props.project, props.requirement)
  const chat = createRequirementChat(props.project, props.requirement)
  const lock = createLockAndPlan(props.project, props.requirement)
  const approval = createPlanApproval(props.project, props.requirement)
  onSettled(() => {
    if (props.firstMessage === undefined) return
    chat.sendMessage(0, props.firstMessage)
    props.onFirstMessageSent()
  })
  return (
    <Dialog
      open
      onClose={props.onClose}
      closeOnOutsidePress={chat.draftText().trim() === ""}
      size="page"
    >
      <Loading fallback={<p class="p-6 text-zinc-500">Loading</p>}>
        <header class="flex h-14 shrink-0 items-center gap-3 border-b border-line px-5">
          <ProjectIcon appearance={panelData().project?.appearance} />
          <span class="text-sm text-zinc-500">{panelData().project?.name}</span>
          <span class="text-zinc-300">/</span>
          <DialogTitle size="small">{panelData().detail.requirement.text}</DialogTitle>
          <span class="rounded-md bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">
            {STATUS_LABEL[panelData().detail.requirement.status] ??
              panelData().detail.requirement.status}
          </span>
          <span class="grow" />
          <span class="text-xs text-zinc-500">
            {panelData().agentName ?? "No agent"} · read only
          </span>
          <DialogCloseButton />
        </header>
        <div class="flex min-h-0 grow">
          <RequirementChatColumn
            messages={panelData().messages}
            agentName={panelData().agentName ?? "Agent"}
            chat={chat}
            canChat={
              panelData().detail.requirement.status === "draft" &&
              panelData().agentName !== undefined
            }
          />
          <StructuredFormAside
            project={props.project}
            detail={panelData().detail}
            lock={lock}
            approval={approval}
          />
        </div>
      </Loading>
    </Dialog>
  )
}
