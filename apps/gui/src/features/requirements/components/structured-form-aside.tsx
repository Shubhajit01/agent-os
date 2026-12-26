import type { ProjectId, RequirementDetail } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Match, Show, Switch } from "solid-js"
import { taskGraphPath } from "@/lib/screen-paths.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import type { LockAndPlan } from "../stores/lock-and-plan.ts"
import type { PlanApproval } from "../stores/plan-approval.ts"
import { canLock, canPlan, lockReadinessChecks } from "../utils/lock-readiness.ts"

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
  const busy = () => {
    const tag = props.lock.lockAndPlanState()._tag
    return tag === "Locking" || tag === "Planning"
  }
  return (
    <>
      <Show when={props.detail.requirement.status === "draft"}>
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
      </Show>
      <Show
        when={props.detail.requirement.status === "draft"}
        fallback={
          <Button
            variant="primary"
            size="large"
            disabled={!canPlan(props.detail) || busy()}
            onClick={() => props.lock.planLockedRequirement()}
          >
            <Show when={props.lock.lockAndPlanState()._tag === "Planning"} fallback="Plan">
              The agent plans the tasks
            </Show>
          </Button>
        }
      >
        <Button
          variant="primary"
          size="large"
          disabled={!canLock(props.detail) || busy()}
          onClick={() => props.lock.lockAndPlan()}
        >
          <Switch fallback="Lock and plan">
            <Match when={props.lock.lockAndPlanState()._tag === "Locking"}>Locking</Match>
            <Match when={props.lock.lockAndPlanState()._tag === "Planning"}>
              The agent plans the tasks
            </Match>
          </Switch>
        </Button>
      </Show>
      <Show when={props.lock.lockAndPlanState()._tag === "Failed"}>
        <AlertText>
          <Show
            when={props.detail.requirement.status === "draft"}
            fallback="Planning did not finish. The requirement is locked; press Plan to try again."
          >
            Locking did not finish. Try again.
          </Show>
        </AlertText>
      </Show>
      <Show when={props.detail.requirement.status === "draft"}>
        <span class="text-xs leading-snug text-zinc-500">
          Locking approves this scope. It never changes after that. Planning starts at once.
        </span>
      </Show>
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
 * The structured form the agent fills; "Lock and plan" for a draft, "Plan" for a locked one,
 * "Approve plan" for a plan that waits for the user.
 */
export function StructuredFormAside(props: {
  project: ProjectId
  detail: RequirementDetail
  lock: LockAndPlan
  approval: PlanApproval
  /** At the bottom: "Discard draft", or "Cancel requirement" once it is locked. */
  endRequirementControls?: JSX.Element
}) {
  const form = () => props.detail.requirement.structured
  return (
    <aside class="flex max-w-95 min-w-0 flex-[1_1_320px] flex-col border-l border-line">
      <div class="flex min-h-0 grow flex-col gap-5 overflow-y-auto p-6">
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
        <Show
          when={
            props.detail.requirement.status === "draft" ||
            props.detail.requirement.status === "locked"
          }
        >
          <LockAndPlanControls detail={props.detail} lock={props.lock} />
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
