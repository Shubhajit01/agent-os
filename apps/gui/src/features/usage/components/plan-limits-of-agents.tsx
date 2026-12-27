import { type Agent, agentDisplayName } from "@agent-os/domain"
import { createUniqueId, For, Loading, Match, Show, Switch } from "solid-js"
import { AgentIcon } from "@/components/icons/agent-icon.tsx"
import { agentListQuestion } from "@/lib/agent-list.ts"
import { createAnswerOnScreen } from "@/lib/kept-answers.ts"
import { InfoTip } from "@/ui/info-tip.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import { ProgressBar } from "@/ui/progress-bar.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { createAgentPlanLimits } from "../api/agent-plan-limits.ts"
import {
  type PlanLimitRow,
  type PlanLimitRowGroup,
  planLimitRowGroupsOf,
} from "../utils/plan-limit-rows.ts"

function LimitWithBar(props: { row: PlanLimitRow }) {
  return (
    <li class="flex flex-col gap-1.5 text-sm">
      <span class="flex justify-between gap-4">
        <span class="truncate">{props.row.name}</span>
        <span class="shrink-0 font-medium tabular-nums">{props.row.used}</span>
      </span>
      <Show when={props.row.usedPercent !== undefined}>
        <ProgressBar
          label={props.row.name}
          value={Math.min(100, Math.max(0, props.row.usedPercent ?? 0))}
          max={100}
          tone={props.row.tone}
        />
      </Show>
      <Show when={props.row.resets}>
        {(resets) => <span class="text-xs text-zinc-500">{resets()}</span>}
      </Show>
    </li>
  )
}

function LimitGroup(props: { group: PlanLimitRowGroup; hasHeading: boolean }) {
  return (
    <div class="flex flex-col gap-3">
      <Show when={props.hasHeading && props.group.name}>
        {(name) => <h4 class="text-xs text-zinc-500">{name()}</h4>}
      </Show>
      <Show when={props.group.isUsedUpBeforeItsLimits}>
        <p class="text-sm text-red-700">The agent takes no more work on this plan now.</p>
      </Show>
      <ul class="flex flex-col gap-4">
        <For each={props.group.rows} keyed={false}>
          {(row) => <LimitWithBar row={row()} />}
        </For>
      </ul>
    </div>
  )
}

function AgentLimits(props: { agent: Agent["name"] }) {
  const state = createAgentPlanLimits(() => props.agent)
  const reasonItCannotAnswer = () => {
    const current = state()
    return current._tag === "CannotAsk" ? current.reason : undefined
  }
  const groups = () => {
    const current = state()
    return current._tag === "Given" ? planLimitRowGroupsOf(current.planLimits) : []
  }
  return (
    <Switch
      fallback={<p class="text-sm text-zinc-600">No plan limits given. An API key has none.</p>}
    >
      <Match when={reasonItCannotAnswer()}>
        {(reason) => (
          <p class="text-sm wrap-anywhere text-zinc-600">The limits did not load. {reason()}</p>
        )}
      </Match>
      <Match when={groups().length > 0}>
        <For each={groups()} keyed={false}>
          {(group) => <LimitGroup group={group()} hasHeading={groups().length > 1} />}
        </For>
      </Match>
    </Switch>
  )
}

function AgentWithItsLimits(props: { agent: Agent["name"] }) {
  const headingId = `plan-limits-${createUniqueId()}`
  return (
    <section aria-labelledby={headingId} class="flex flex-col gap-4">
      <h3 id={headingId} class="flex items-center gap-2 text-base font-medium">
        <AgentIcon agent={props.agent} size={18} />
        {agentDisplayName(props.agent)}
      </h3>
      <Loading
        fallback={
          <LoadingPlaceholder label="Loading plan limits" class="flex flex-col gap-4">
            <Skeleton class="h-10" />
            <Skeleton class="h-10" />
          </LoadingPlaceholder>
        }
      >
        <AgentLimits agent={props.agent} />
      </Loading>
    </section>
  )
}

/** How much of the user's plan is used, for each agent. Each one shows as soon as it answers. */
export function PlanLimitsOfAgents() {
  const agents = createAnswerOnScreen(() => agentListQuestion)
  return (
    <Loading>
      <Show when={agents().length > 0}>
        <div class="flex flex-col gap-6">
          <div class="flex items-center gap-1">
            <SectionHeading>Plan limits</SectionHeading>
            <InfoTip
              label="Plan limits"
              text="The limits are of your account with each agent. Work in other apps and on other computers counts too."
            />
          </div>
          <div class="grid gap-x-16 gap-y-10 md:grid-cols-2">
            <For each={agents()} keyed={(agent) => agent.name}>
              {(agent) => <AgentWithItsLimits agent={agent().name} />}
            </For>
          </div>
        </div>
      </Show>
    </Loading>
  )
}
