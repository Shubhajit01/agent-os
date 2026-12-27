import {
  agentDisplayName,
  type ProjectId,
  ReplaceableRequirementStatus,
  type RequirementId,
  type RequirementStatus,
  requirementDisplayName,
  requirementNumberText,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Loading, onSettled, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { SpentAmountWithDetails } from "@/components/spent-amount.tsx"
import { Button, IconButton } from "@/ui/button.tsx"
import { Dialog, DialogCloseButton, DialogTitle } from "@/ui/dialog.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createRequirementPanelData } from "../api/requirement-panel-data.ts"
import { createDraftDiscarding } from "../stores/draft-discarding.ts"
import { createLockAndPlan } from "../stores/lock-and-plan.ts"
import { createPlanApproval } from "../stores/plan-approval.ts"
import { createRequirementCancelling } from "../stores/requirement-cancelling.ts"
import { createRequirementChat } from "../stores/requirement-chat.ts"
import { createRequirementEffortChoice } from "../stores/requirement-effort-choice.ts"
import { createRequirementRenaming } from "../stores/requirement-renaming.ts"
import { createRequirementReplacement } from "../stores/requirement-replacement.ts"
import type { RequirementPlanning } from "../utils/requirement-planning.ts"
import { AgentAndEffortChoice } from "./agent-and-effort-choice.tsx"
import { DiscardDraftDialog } from "./discard-draft-dialog.tsx"
import { OpenQuestionsToAnswer } from "./open-questions-to-answer.tsx"
import { RenameRequirementDialog } from "./rename-requirement-dialog.tsx"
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
  discarded: "Discarded",
}

const statusLabelOf = (status: RequirementStatus, planning: RequirementPlanning): string => {
  if (status !== "locked") return STATUS_LABEL[status]
  if (planning._tag === "AgentPlans") return "Planning"
  return planning._tag === "PlanningFailed" ? "Planning failed" : STATUS_LABEL.locked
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
  const requirement = () => panelData().detail.requirement
  const replacement = createRequirementReplacement(
    props.project,
    props.requirement,
    () => requirement().effortLimit,
    props.openRequirement,
  )
  const cancelling = createRequirementCancelling(props.project, props.requirement)
  const renaming = createRequirementRenaming(props.project, requirement)
  const effortChoice = createRequirementEffortChoice(props.project, requirement)
  const discarding = createDraftDiscarding(props.project, props.requirement, () => props.onClose())
  const agentName = () => {
    const { agent } = panelData()
    return agent === undefined ? undefined : agentDisplayName(agent.name)
  }
  const isReplaceable = () => canBeReplacedOrCancelled(requirement().status)
  const effortSaveFailure = () => {
    const state = effortChoice.effortChoiceState()
    return state._tag === "SaveFailed" ? state.reason : undefined
  }
  const agentAndEffort = () => (
    <Show when={panelData().agent}>
      {(agent) => (
        <AgentAndEffortChoice
          agent={agent()}
          effortLimit={requirement().effortLimit}
          chooseEffortLimit={(limit) => effortChoice.chooseEffortLimit(limit)}
          saveFailure={effortSaveFailure()}
        />
      )}
    </Show>
  )
  const agentAndEffortOfTheChange = () => (
    <Show when={panelData().agent}>
      {(agent) => (
        <AgentAndEffortChoice
          agent={agent()}
          effortLimit={replacement.effortLimit()}
          chooseEffortLimit={(limit) => replacement.chooseEffortLimit(limit)}
          effortOf="the new draft"
        />
      )}
    </Show>
  )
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
          <span class="shrink-0 text-sm whitespace-nowrap text-zinc-500">
            {requirementNumberText(requirement())}
          </span>
          <DialogTitle size="small">{requirementDisplayName(requirement())}</DialogTitle>
          <IconButton size="small" label="Rename" onClick={() => renaming.startRenaming()}>
            <SolarIcon name="pen" size={16} />
          </IconButton>
          <span class="shrink-0 rounded-md bg-zinc-100 px-2 py-0.5 text-xs whitespace-nowrap text-zinc-600">
            {statusLabelOf(requirement().status, panelData().planning)}
          </span>
          <span class="grow" />
          <Show when={requirement().status !== "draft"}>
            <span class="flex shrink-0 items-center gap-1 text-sm">{agentAndEffort()}</span>
          </Show>
          <span class="shrink-0 text-xs text-zinc-500">
            <SpentAmountWithDetails on={{ requirement: props.requirement }} />
          </span>
          <DialogCloseButton />
        </header>
        <div class="flex min-h-0 grow">
          <RequirementChatColumn
            messages={panelData().messages}
            agentName={agentName() ?? "Agent"}
            agent={panelData().agent}
            chat={chat}
            canChat={requirement().status === "draft" && panelData().agent !== undefined}
            agentAndEffort={agentAndEffort()}
            boxWhenChatIsOver={
              <Show when={isReplaceable()}>
                <ChangeRequirementBox
                  replacement={replacement}
                  agentAndEffort={agentAndEffortOfTheChange()}
                />
              </Show>
            }
          />
          <StructuredFormAside
            project={props.project}
            detail={panelData().detail}
            planning={panelData().planning}
            projectIsPaused={panelData().projectIsPaused}
            numberLinks={panelData().numberLinks}
            agent={panelData().agent}
            lock={lock}
            approval={approval}
            questionsToAnswer={
              <OpenQuestionsToAnswer
                project={props.project}
                discussions={panelData().detail.openDiscussions}
              />
            }
            endRequirementControls={
              <>
                <Show when={requirement().status === "draft"}>
                  <Button variant="danger" onClick={() => discarding.askToDiscard()}>
                    Discard draft
                  </Button>
                </Show>
                <Show when={isReplaceable() || cancelling.cancellingState()._tag === "Cancelled"}>
                  <CancelRequirementControls cancelling={cancelling} />
                </Show>
              </>
            }
          />
        </div>
        <RenameRequirementDialog renaming={renaming} />
        <DiscardDraftDialog
          requirementName={requirementDisplayName(requirement())}
          discarding={discarding}
        />
      </Loading>
    </Dialog>
  )
}
