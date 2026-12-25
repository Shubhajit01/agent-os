import type { ProjectId, RequirementId, RequirementStatus } from "@agent-os/domain"
import { Loading, onSettled } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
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

function CloseButton(props: { onClose: () => void }) {
  return (
    <button
      type="button"
      aria-label="Close"
      class="flex size-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100"
      onClick={() => props.onClose()}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      >
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  )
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
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="requirement-panel-title"
      class="fixed inset-x-6 top-6 bottom-6 mx-auto flex max-w-300 flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-xl"
      onKeyDown={(event) => {
        if (event.key === "Escape") props.onClose()
      }}
    >
      <Loading fallback={<p class="p-6 text-zinc-500">Loading</p>}>
        <header class="flex h-14 shrink-0 items-center gap-3 border-b border-line px-5">
          <ProjectIcon appearance={panelData().project?.appearance} />
          <span class="text-sm text-zinc-500">{panelData().project?.name}</span>
          <span class="text-zinc-300">/</span>
          <h1 id="requirement-panel-title" class="truncate text-sm font-medium">
            {panelData().detail.requirement.text}
          </h1>
          <span class="rounded-md bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">
            {STATUS_LABEL[panelData().detail.requirement.status] ??
              panelData().detail.requirement.status}
          </span>
          <span class="grow" />
          <span class="text-xs text-zinc-500">
            {panelData().agentName ?? "No agent"} · read only
          </span>
          <CloseButton onClose={props.onClose} />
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
    </section>
  )
}
