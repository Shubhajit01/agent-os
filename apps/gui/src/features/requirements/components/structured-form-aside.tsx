import type { Agent, ProjectId, RequirementDetail } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Show } from "solid-js"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { taskGraphPath } from "@/lib/screen-paths.ts"
import type { WorkNumberLinks } from "@/lib/work-number-links.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import type { LockAndPlan } from "../stores/lock-and-plan.ts"
import type { PlanApproval } from "../stores/plan-approval.ts"
import { canLock, lockReadinessChecks } from "../utils/lock-readiness.ts"
import { plannedTasksHeading, whatHappensWithTasksNow } from "../utils/planned-tasks.ts"
import type { RequirementPlanning } from "../utils/requirement-planning.ts"
import { PlanningStatus } from "./planning-status.tsx"

function FormList(props: { heading: string; items: ReadonlyArray<string>; numbered?: boolean }) {
  return (
    <Show when={props.items.length > 0}>
      <div class="flex flex-col gap-2">
        <h3 class="text-sm font-medium">{props.heading}</h3>
        <For each={props.items}>
          {(item, index) => (
            <div class="flex gap-2 text-sm leading-normal">
              <Show when={props.numbered}>
                <span class="mt-px flex size-5 shrink-0 items-center justify-center rounded-lg border border-zinc-300 font-mono text-xs text-zinc-600">
                  {index() + 1}
                </span>
              </Show>
              <span>{item}</span>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

function LockAndPlanControls(props: { detail: RequirementDetail; lock: LockAndPlan }) {
  const lockAndPlanIsRunning = () => {
    const tag = props.lock.lockAndPlanState()._tag
    return tag === "Locking" || tag === "Planning"
  }
  const failure = () => {
    const state = props.lock.lockAndPlanState()
    return state._tag === "Failed" ? state.reason : undefined
  }
  return (
    <>
      <div class="flex flex-col gap-2">
        <span class="text-sm font-medium">Ready to lock</span>
        <For each={lockReadinessChecks(props.detail)}>
          {(check) => (
            <span class="flex items-center gap-2 text-xs text-zinc-700">
              <StatusDot tone={check.holds ? "green" : "gray"} />
              {check.label}
            </span>
          )}
        </For>
      </div>
      <Button
        variant="primary"
        size="large"
        disabled={!canLock(props.detail)}
        busy={lockAndPlanIsRunning()}
        onClick={() => props.lock.lockAndPlan()}
      >
        Lock and plan
      </Button>
      <Show when={failure()}>
        {(reason) => <AlertText>The requirement was not locked: {reason()}</AlertText>}
      </Show>
      <span class="text-xs leading-snug text-zinc-500">
        Locking approves this scope. It never changes after that. The agent then plans the tasks at
        once.
      </span>
    </>
  )
}

function PlannedTasksSummary(props: {
  project: ProjectId
  detail: RequirementDetail
  projectIsPaused: boolean
  numberLinks: WorkNumberLinks
}) {
  return (
    <>
      <div role="status" class="flex flex-col gap-1">
        <span class="text-sm font-medium">{plannedTasksHeading(props.detail.tasks)}</span>
        <span class="text-xs leading-snug text-zinc-500">
          <TextWithNumberLinks
            text={whatHappensWithTasksNow(props.detail.tasks, props.projectIsPaused)}
            links={props.numberLinks}
          />
        </span>
      </div>
      <ButtonLink
        variant="primary"
        size="large"
        href={taskGraphPath(props.project, props.detail.requirement.id)}
      >
        See the tasks
      </ButtonLink>
    </>
  )
}

function PlanApprovalControls(props: {
  project: ProjectId
  detail: RequirementDetail
  approval: PlanApproval
}) {
  const approvalIsBusy = () => {
    const tag = props.approval.planApprovalState()._tag
    return tag === "Approving" || tag === "Approved"
  }
  return (
    <>
      <div class="flex flex-col gap-1">
        <span class="text-sm font-medium">The plan waits for you</span>
        <span class="text-xs leading-snug text-zinc-500">
          The agent planned {props.detail.progress.total}{" "}
          {props.detail.progress.total === 1 ? "task" : "tasks"}. No task starts before you approve.
          To turn the plan down, cancel or change the requirement.
        </span>
      </div>
      <a
        href={taskGraphPath(props.project, props.detail.requirement.id)}
        class="text-sm text-zinc-700 underline underline-offset-4"
      >
        See the tasks
      </a>
      <Button
        variant="primary"
        size="large"
        disabled={approvalIsBusy()}
        onClick={() => props.approval.approvePlan()}
      >
        <Show
          when={props.approval.planApprovalState()._tag === "Approving"}
          fallback="Approve plan"
        >
          Approving
        </Show>
      </Button>
      <Show when={props.approval.planApprovalState()._tag === "Failed"}>
        <AlertText>The approval did not finish. Try again.</AlertText>
      </Show>
    </>
  )
}

/**
 * The structured form the agent fills, and under it what happens now: "Lock and plan" for a draft, how
 * the plan goes for a locked one, "Approve plan" for a plan that waits for the user, then the tasks.
 */
export function StructuredFormAside(props: {
  project: ProjectId
  detail: RequirementDetail
  planning: RequirementPlanning
  projectIsPaused: boolean
  numberLinks: WorkNumberLinks
  agent: Agent | undefined
  lock: LockAndPlan
  approval: PlanApproval
  /** At the top: the agent's open questions, with their answer boxes. */
  questionsToAnswer?: JSX.Element
  /** At the bottom: "Discard draft", or "Cancel requirement" once it is locked. */
  endRequirementControls?: JSX.Element
}) {
  const form = () => props.detail.requirement.structured
  const showsPlannedTasks = () =>
    props.detail.tasks.length > 0 &&
    ["planned", "blocked", "failed", "done"].includes(props.detail.requirement.status)
  return (
    <aside class="flex max-w-95 min-w-0 flex-[1_1_320px] flex-col border-l border-line">
      <div class="flex min-h-0 grow flex-col gap-5 overflow-y-auto p-6">
        {props.questionsToAnswer}
        <Show
          when={form()}
          fallback={
            <Show when={props.detail.requirement.status === "draft"}>
              <p class="text-sm text-zinc-500">The agent fills this in as you chat.</p>
            </Show>
          }
        >
          {(structured) => (
            <>
              <div class="flex flex-col gap-2">
                <h3 class="text-sm font-medium">Goal</h3>
                <p class="text-sm leading-relaxed">{structured().goal}</p>
              </div>
              <FormList
                heading="Acceptance criteria"
                items={structured().acceptanceCriteria}
                numbered
              />
              <FormList heading="Constraints" items={structured().constraints} />
              <FormList heading="Out of scope" items={structured().outOfScope} />
            </>
          )}
        </Show>
      </div>
      <div class="flex shrink-0 flex-col gap-5 border-t border-line p-6 empty:hidden">
        <Show when={props.detail.requirement.status === "draft"}>
          <LockAndPlanControls detail={props.detail} lock={props.lock} />
        </Show>
        <Show when={props.detail.requirement.status === "locked"}>
          <PlanningStatus
            planning={props.planning}
            agent={props.agent}
            lock={props.lock}
            numberLinks={props.numberLinks}
          />
        </Show>
        <Show when={showsPlannedTasks()}>
          <PlannedTasksSummary
            project={props.project}
            detail={props.detail}
            projectIsPaused={props.projectIsPaused}
            numberLinks={props.numberLinks}
          />
        </Show>
        <Show when={props.detail.requirement.status === "waiting_for_approval"}>
          <PlanApprovalControls
            project={props.project}
            detail={props.detail}
            approval={props.approval}
          />
        </Show>
        {props.endRequirementControls}
      </div>
    </aside>
  )
}
