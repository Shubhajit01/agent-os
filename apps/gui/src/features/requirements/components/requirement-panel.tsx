import {
  agentDisplayName,
  type ModelSettingsOfRequirement,
  type ProjectId,
  ReplaceableRequirementStatus,
  type RequirementId,
  type RequirementStatus,
  requirementDisplayName,
  requirementNumberText,
} from "@agent-os/domain"
import { Schema } from "effect"
import { createEffect, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { TokensUsedWithDetails } from "@/components/tokens-used.tsx"
import { Button, IconButton } from "@/ui/button.tsx"
import { Dialog, DialogCloseButton, DialogTitle } from "@/ui/dialog.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"
import { createRequirementPanelData } from "../api/requirement-panel-data.ts"
import { createDraftDiscarding } from "../stores/draft-discarding.ts"
import { createLockAndPlan } from "../stores/lock-and-plan.ts"
import { createPlanApproval } from "../stores/plan-approval.ts"
import { createRequirementCancelling } from "../stores/requirement-cancelling.ts"
import { createRequirementChat } from "../stores/requirement-chat.ts"
import { createRequirementModelSettingsChoice } from "../stores/requirement-model-settings-choice.ts"
import { createRequirementRenaming } from "../stores/requirement-renaming.ts"
import { createRequirementReplacement } from "../stores/requirement-replacement.ts"
import type { RequirementPlanning } from "../utils/requirement-planning.ts"
import { AgentModelAndEffortChoice } from "./agent-model-and-effort-choice.tsx"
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
  /** Opens another requirement's panel. */
  openRequirement: (requirement: RequirementId) => void
  onClose: () => void
}) {
  const panelData = createRequirementPanelData(props.project, props.requirement)
  const chat = createRequirementChat(props.project, props.requirement)
  const lock = createLockAndPlan(props.project, props.requirement)
  const approval = createPlanApproval(props.project, props.requirement)
  const requirement = () => panelData().detail.requirement
  const modelSettingsOfRequirement = (): ModelSettingsOfRequirement => {
    const { modelChoice, effortLimit } = requirement()
    return {
      ...(modelChoice === undefined ? {} : { modelChoice }),
      ...(effortLimit === undefined ? {} : { effortLimit }),
    }
  }
  const replacement = createRequirementReplacement(
    props.project,
    props.requirement,
    () => modelSettingsOfRequirement(),
    props.openRequirement,
  )
  const cancelling = createRequirementCancelling(props.project, props.requirement)
  const renaming = createRequirementRenaming(props.project, requirement)
  const modelSettingsChoice = createRequirementModelSettingsChoice(props.project, requirement)
  const discarding = createDraftDiscarding(props.project, requirement, () => props.onClose())
  const agentName = () => {
    const { agent } = panelData()
    return agent === undefined ? undefined : agentDisplayName(agent.name)
  }
  const isReplaceable = () => canBeReplacedOrCancelled(requirement().status)
  const choiceSaveFailure = () => {
    const state = modelSettingsChoice.modelSettingsChoiceState()
    return state._tag === "SaveFailed" ? state.reason : undefined
  }
  const agentModelAndEffort = () => (
    <Show when={panelData().agent}>
      {(agent) => (
        <AgentModelAndEffortChoice
          agent={agent()}
          chosen={modelSettingsOfRequirement()}
          chooseModel={(modelChoice) => modelSettingsChoice.chooseModelChoice(modelChoice)}
          chooseEffortLimit={(limit) => modelSettingsChoice.chooseEffortLimit(limit)}
          saveFailure={choiceSaveFailure()}
        />
      )}
    </Show>
  )
  const agentModelAndEffortOfTheChange = () => (
    <Show when={panelData().agent}>
      {(agent) => (
        <AgentModelAndEffortChoice
          agent={agent()}
          chosen={replacement.chosenModelSettings()}
          chooseModel={(modelChoice) => replacement.chooseModelChoice(modelChoice)}
          chooseEffortLimit={(limit) => replacement.chooseEffortLimit(limit)}
          settingsOf="the new draft"
        />
      )}
    </Show>
  )
  // A draft with an empty chat gets its first turn when its panel opens, with the draft's text.
  const textForTheFirstTurn = () => {
    const { detail, messages, agent } = panelData()
    const isNewDraft = detail.requirement.status === "draft" && messages.length === 0
    return agent !== undefined && isNewDraft ? detail.requirement.text : undefined
  }
  createEffect(textForTheFirstTurn, (text) => {
    if (text !== undefined) chat.startFirstTurn(text)
  })
  return (
    <Dialog
      open
      onClose={props.onClose}
      closeOnOutsidePress={chat.draftText().trim() === ""}
      size="page"
    >
      <Loading fallback={<WaitingForContent label="Loading the requirement" />}>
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
          <span class="shrink-0 text-xs text-zinc-500">
            <TokensUsedWithDetails on={{ requirement: props.requirement }} />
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
            agentModelAndEffort={agentModelAndEffort()}
            questionsToAnswer={
              <OpenQuestionsToAnswer
                project={props.project}
                requirement={props.requirement}
                discussions={panelData().detail.openDiscussions}
              />
            }
            boxWhenChatIsOver={
              <Show when={isReplaceable()}>
                <ChangeRequirementBox
                  replacement={replacement}
                  agentModelAndEffort={agentModelAndEffortOfTheChange()}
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
