import type { Agent } from "@agent-os/domain"
import { agentDisplayName } from "@agent-os/domain"
import { Match, Show, Switch } from "solid-js"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import type { WorkNumberLinks } from "@/lib/work-number-links.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { Spinner } from "@/ui/spinner.tsx"
import type { LockAndPlan } from "../stores/lock-and-plan.ts"
import { planningFailureInWords, type RequirementPlanning } from "../utils/requirement-planning.ts"
import { AgentSignInNotice } from "./agent-sign-in-notice.tsx"

const timeOfDay = (at: { readonly epochMilliseconds: number }) =>
  new Date(at.epochMilliseconds).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

function AgentPlansNow(props: {
  agentName: string
  since: { readonly epochMilliseconds: number }
}) {
  return (
    <div role="status" class="flex flex-col gap-2">
      <span class="flex items-center gap-2 text-sm font-medium">
        <Spinner label="Planning" />
        {props.agentName} plans the tasks
      </span>
      <span class="text-xs leading-snug text-zinc-500">
        Started at {timeOfDay(props.since)}. This can take a few minutes. The tasks show here when
        they are ready. You can close this panel: the planning goes on.
      </span>
    </div>
  )
}

function PlanButton(props: {
  label: string
  lock: LockAndPlan
  /** "outline" when another button, such as "Sign in", comes first. */
  variant?: "primary" | "outline"
}) {
  return (
    <Button
      variant={props.variant ?? "primary"}
      size="large"
      busy={props.lock.lockAndPlanState()._tag === "Planning"}
      onClick={() => props.lock.planLockedRequirement()}
    >
      {props.label}
    </Button>
  )
}

function PlanningFailure(props: {
  failure: { readonly errorCode: string; readonly message: string }
  agent: Agent | undefined
  lock: LockAndPlan
}) {
  const inWords = () => planningFailureInWords(props.failure)
  return (
    <>
      <div class="flex flex-col gap-1">
        <span class="text-sm font-medium">Planning failed</span>
        <AlertText>{inWords().whatHappened}</AlertText>
        <Show when={inWords().details}>
          {(details) => (
            <span class="max-h-32 overflow-y-auto text-xs leading-snug wrap-anywhere text-zinc-500">
              {details()}
            </span>
          )}
        </Show>
      </div>
      <Switch fallback={<PlanButton label="Plan again" lock={props.lock} />}>
        <Match when={props.failure.errorCode === "AgentNotFound" && props.agent === undefined}>
          <ButtonLink variant="primary" size="large" href="/settings">
            Add an agent in Settings
          </ButtonLink>
        </Match>
        <Match when={props.failure.errorCode === "AgentAuthRequired" && props.agent}>
          {(agent) => (
            <>
              <AgentSignInNotice agent={agent().name} nextStep="Plan again." />
              <PlanButton label="Plan again" lock={props.lock} variant="outline" />
            </>
          )}
        </Match>
      </Switch>
    </>
  )
}

/** A locked requirement: the agent plans it, or why it does not and what the user can do. */
export function PlanningStatus(props: {
  planning: RequirementPlanning
  agent: Agent | undefined
  lock: LockAndPlan
  numberLinks: WorkNumberLinks
}) {
  const failure = () => (props.planning._tag === "PlanningFailed" ? props.planning : undefined)
  const reasonThePlanDidNotStart = () => {
    const state = props.lock.lockAndPlanState()
    return state._tag === "Failed" ? state.reason : undefined
  }
  const runningPlan = () => (props.planning._tag === "AgentPlans" ? props.planning : undefined)
  const otherPlan = () =>
    props.planning._tag === "AnotherRequirementIsPlanned" ? props.planning : undefined
  return (
    <Switch
      fallback={
        <>
          <span class="text-sm font-medium">This requirement has no tasks yet</span>
          <Show when={reasonThePlanDidNotStart()}>
            {(reason) => <AlertText>The plan did not start: {reason()}</AlertText>}
          </Show>
          <PlanButton label="Plan the tasks" lock={props.lock} />
        </>
      }
    >
      <Match when={runningPlan()}>
        {(plan) => (
          <AgentPlansNow
            agentName={props.agent === undefined ? "The agent" : agentDisplayName(props.agent.name)}
            since={plan().since}
          />
        )}
      </Match>
      <Match when={otherPlan()}>
        {(plan) => (
          <div role="status" class="flex flex-col gap-1">
            <span class="text-sm font-medium">Waits for another plan</span>
            <span class="text-xs leading-snug text-zinc-500">
              <TextWithNumberLinks
                text={`The agent plans ${plan().otherRequirement} now. You can plan this requirement when that ends.`}
                links={props.numberLinks}
              />
            </span>
          </div>
        )}
      </Match>
      <Match when={failure()}>
        {(problem) => <PlanningFailure failure={problem()} agent={props.agent} lock={props.lock} />}
      </Match>
    </Switch>
  )
}
