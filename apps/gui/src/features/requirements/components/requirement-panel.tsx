import {
  agentDisplayName,
  type ProjectId,
  ReplaceableRequirementStatus,
  type RequirementId,
  type RequirementStatus,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Loading, onSettled, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { Dialog, DialogCloseButton, DialogTitle } from "@/ui/dialog.tsx"
import { createRequirementPanelData } from "../api/requirement-panel-data.ts"
import { createLockAndPlan } from "../stores/lock-and-plan.ts"
import { createPlanApproval } from "../stores/plan-approval.ts"
import { createRequirementCancelling } from "../stores/requirement-cancelling.ts"
import { createRequirementChat } from "../stores/requirement-chat.ts"
import { createRequirementReplacement } from "../stores/requirement-replacement.ts"
import { CancelRequirementControls, ChangeRequirementBox } from "./requirement-change-controls.tsx"
import { RequirementChatColumn } from "./requirement-chat-column.tsx"
import { StructuredFormAside } from "./structured-form-aside.tsx"

const STATUS_LABEL: Record<RequirementStatus, string> = {
  draft: "Draft",
  locked: "Locked",
  waiting_for_approval: "Plan waits for you",
  planned: "Planned",
  done: "Done",
  failed: "Failed",
  blocked: "Blocked",
  replaced: "Replaced",
  cancelled: "Cancelled",
}

const canBeReplacedOrCancelled = Schema.is(ReplaceableRequirementStatus)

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
  /** Opens another requirement's panel; `firstMessage` is sent there as its first chat message. */
  openRequirement: (requirement: RequirementId, firstMessage: string) => void
  onClose: () => void
}) {
  const panelData = createRequirementPanelData(props.project, props.requirement)
  const chat = createRequirementChat(props.project, props.requirement)
  const lock = createLockAndPlan(props.project, props.requirement)
  const approval = createPlanApproval(props.project, props.requirement)
  const replacement = createRequirementReplacement(
    props.project,
    props.requirement,
    props.openRequirement,
  )
  const cancelling = createRequirementCancelling(props.project, props.requirement)
  const agentName = () => {
    const { agent } = panelData()
    return agent === undefined ? undefined : agentDisplayName(agent.name)
  }
  const isReplaceable = () => canBeReplacedOrCancelled(panelData().detail.requirement.status)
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
      <Loading fallback={<p class="late-appearance p-6 text-zinc-500">Loading</p>}>
        <header class="flex h-14 shrink-0 items-center gap-3 border-b border-line px-5">
          <ProjectIcon appearance={panelData().project?.appearance} />
          <span class="shrink-0 text-sm whitespace-nowrap text-zinc-500">
            {panelData().project?.name}
          </span>
          <DialogTitle size="small">{panelData().detail.requirement.text}</DialogTitle>
          <span class="shrink-0 rounded-md bg-zinc-100 px-2 py-0.5 text-xs whitespace-nowrap text-zinc-600">
            {STATUS_LABEL[panelData().detail.requirement.status]}
          </span>
          <span class="grow" />
          <span class="shrink-0 text-xs whitespace-nowrap text-zinc-500">
            {agentName() ?? "No agent"}
          </span>
          <DialogCloseButton />
        </header>
        <div class="flex min-h-0 grow">
          <RequirementChatColumn
            messages={panelData().messages}
            agentName={agentName() ?? "Agent"}
            agent={panelData().agent}
            chat={chat}
            canChat={
              panelData().detail.requirement.status === "draft" && panelData().agent !== undefined
            }
            boxWhenChatIsOver={
              <Show when={isReplaceable()}>
                <ChangeRequirementBox replacement={replacement} />
              </Show>
            }
          />
          <StructuredFormAside
            project={props.project}
            detail={panelData().detail}
            lock={lock}
            approval={approval}
            cancelControls={
              <Show when={isReplaceable() || cancelling.cancellingState()._tag === "Cancelled"}>
                <CancelRequirementControls cancelling={cancelling} />
              </Show>
            }
          />
        </div>
      </Loading>
    </Dialog>
  )
}
