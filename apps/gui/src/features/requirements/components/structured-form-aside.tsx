import type { ProjectId, RequirementDetail } from "@agent-os/domain"
import { For, Match, Show, Switch } from "solid-js"
import { taskGraphPath } from "@/lib/screen-paths.ts"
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
                <span
                  aria-hidden="true"
                  class={`size-2 rounded-full ${check.holds ? "bg-green-600" : "bg-zinc-300"}`}
                />
                {check.label}
              </span>
            )}
          </For>
        </div>
      </Show>
      <Show
        when={props.detail.requirement.status === "draft"}
        fallback={
          <button
            type="button"
            class="h-10 rounded-xl bg-zinc-900 text-sm font-medium text-white disabled:opacity-50"
            disabled={!canPlan(props.detail) || busy()}
            onClick={() => props.lock.planLockedRequirement()}
          >
            <Show when={props.lock.lockAndPlanState()._tag === "Planning"} fallback="Plan">
              The agent plans the tasks
            </Show>
          </button>
        }
      >
        <button
          type="button"
          class="h-10 rounded-xl bg-zinc-900 text-sm font-medium text-white disabled:opacity-50"
          disabled={!canLock(props.detail) || busy()}
          onClick={() => props.lock.lockAndPlan()}
        >
          <Switch fallback="Lock and plan">
            <Match when={props.lock.lockAndPlanState()._tag === "Locking"}>Locking</Match>
            <Match when={props.lock.lockAndPlanState()._tag === "Planning"}>
              The agent plans the tasks
            </Match>
          </Switch>
        </button>
      </Show>
      <Show when={props.lock.lockAndPlanState()._tag === "Failed"}>
        <span class="text-xs text-red-700" role="alert">
          <Show
            when={props.detail.requirement.status === "draft"}
            fallback="Planning did not finish. The requirement is locked; press Plan to try again."
          >
            Locking did not finish. Try again.
          </Show>
        </span>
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
      <button
        type="button"
        class="h-10 rounded-xl bg-zinc-900 text-sm font-medium text-white disabled:opacity-50"
        disabled={approvalIsBusy()}
        onClick={() => props.approval.approvePlan()}
      >
        <Show
          when={props.approval.planApprovalState()._tag === "Approving"}
          fallback="Approve plan"
        >
          Approving
        </Show>
      </button>
      <Show when={props.approval.planApprovalState()._tag === "Failed"}>
        <span class="text-xs text-red-700" role="alert">
          The approval did not finish. Try again.
        </span>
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
}) {
  const form = () => props.detail.requirement.structured
  return (
    <aside class="flex max-w-95 min-w-0 flex-[1_1_320px] flex-col gap-5 border-l border-line p-6">
      <div class="flex flex-col gap-1">
        <span class="text-xs text-zinc-500">Structured form · the agent fills it</span>
        <h2 class="text-xl font-medium tracking-tight">{props.detail.requirement.text}</h2>
      </div>
      <Show
        when={form()}
        fallback={<p class="text-sm text-zinc-500">The agent writes the form as the chat goes.</p>}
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
      <span class="grow" />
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
    </aside>
  )
}
