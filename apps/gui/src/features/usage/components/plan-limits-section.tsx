import { type AgentName, agentDisplayName } from "@agent-os/domain"
import { createUniqueId, For, Match, Show, Switch } from "solid-js"
import { AgentIcon } from "@/components/icons/agent-icon.tsx"
import { SETUP_PATH } from "@/lib/screen-paths.ts"
import { ButtonLink } from "@/ui/button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { LimitBar } from "@/ui/limit-bar.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import type { AgentPlanLimitsState, PlanLimitsOfAgents } from "../api/agent-plan-limits.ts"
import {
  type PlanLimitRow,
  type PlanLimitRowGroup,
  planLimitRowGroupsOf,
} from "../utils/plan-limit-rows.ts"

function LimitCard(props: { row: PlanLimitRow }) {
  return (
    <li class="grid items-center gap-x-8 gap-y-3 rounded-xl border border-line p-5 md:grid-cols-[180px_minmax(0,1fr)]">
      <span class="flex flex-col gap-1">
        <span class="truncate text-sm font-medium">{props.row.name}</span>
        <span class="flex items-baseline gap-1.5">
          <span class="text-3xl font-semibold tracking-tight tabular-nums">{props.row.amount}</span>
          <span class="text-sm text-zinc-500">{props.row.word}</span>
        </span>
        <Show when={props.row.detail}>
          {(detail) => <span class="text-xs text-zinc-500">{detail()}</span>}
        </Show>
      </span>
      <Show
        when={props.row.percentLeft !== undefined}
        fallback={<span class="text-xs text-zinc-500">{resetNoteOf(props.row)}</span>}
      >
        <LimitBar
          label={props.row.name}
          left={props.row.percentLeft ?? 0}
          mark={props.row.percentLeftAtEvenPace}
          note={resetNoteOf(props.row)}
          noteTitle={props.row.reset && `Resets ${props.row.reset.moment}`}
          tone={props.row.tone}
        />
      </Show>
    </li>
  )
}

const resetNoteOf = ({ reset }: PlanLimitRow) => reset && `Resets in ${reset.timeLeft}`

function LimitGroup(props: { group: PlanLimitRowGroup; hasHeading: boolean }) {
  return (
    <div class="flex flex-col gap-3">
      <Show when={props.hasHeading && props.group.name}>
        {(name) => <h4 class="text-xs text-zinc-500">{name()}</h4>}
      </Show>
      <Show when={props.group.isUsedUpBeforeItsLimits}>
        <p class="text-sm text-red-700">The agent takes no more work on this plan now.</p>
      </Show>
      <ul class="flex flex-col gap-3">
        <For each={props.group.rows} keyed={false}>
          {(row) => <LimitCard row={row()} />}
        </For>
      </ul>
    </div>
  )
}

function AgentLimits(props: { state: AgentPlanLimitsState }) {
  const reasonItCannotAnswer = () =>
    props.state._tag === "CannotAsk" ? props.state.reason : undefined
  const groups = () =>
    props.state._tag === "Given" ? planLimitRowGroupsOf(props.state.planLimits) : []
  return (
    <Switch
      fallback={<p class="text-sm text-zinc-600">No plan limits given. An API key has none.</p>}
    >
      <Match when={props.state._tag === "NotSignedIn"}>
        <div class="flex items-center justify-between gap-4">
          <p class="text-sm text-zinc-600">Not signed in.</p>
          <ButtonLink variant="outline" href={SETUP_PATH}>
            Sign in
          </ButtonLink>
        </div>
      </Match>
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

function AgentWithItsLimits(props: { agent: AgentName; state: AgentPlanLimitsState | undefined }) {
  const headingId = `plan-limits-${createUniqueId()}`
  return (
    <section aria-labelledby={headingId} class="flex flex-col gap-4">
      <h3 id={headingId} class="flex items-center gap-2 text-base font-medium">
        <AgentIcon agent={props.agent} size={18} />
        {agentDisplayName(props.agent)}
      </h3>
      <Show
        when={props.state}
        fallback={
          <LoadingPlaceholder label="Loading plan limits" class="flex flex-col gap-4">
            <Skeleton class="h-24" />
            <Skeleton class="h-24" />
          </LoadingPlaceholder>
        }
      >
        {(state) => <AgentLimits state={state()} />}
      </Show>
    </section>
  )
}

/** How much of the user's plan is left, for each agent. */
export function PlanLimitsSection(props: { planLimits: PlanLimitsOfAgents }) {
  const reasonListDidNotLoad = () => {
    const list = props.planLimits.agentList()
    return list._tag === "AgentListDidNotLoad" ? list.reason : undefined
  }
  return (
    <Switch>
      <Match when={reasonListDidNotLoad()}>
        {(reason) => (
          <p class="text-sm wrap-anywhere text-zinc-600">The limits did not load. {reason()}</p>
        )}
      </Match>
      <Match
        when={
          props.planLimits.agentList()._tag === "Listed" && props.planLimits.agents().length === 0
        }
      >
        <EmptyState
          title="No agent yet"
          action={<ButtonLink href={SETUP_PATH}>Set up an agent</ButtonLink>}
        />
      </Match>
      <Match when={props.planLimits.agents().length > 0}>
        <div class="flex flex-col gap-10">
          <For each={props.planLimits.agents()}>
            {(agent) => (
              <AgentWithItsLimits agent={agent} state={props.planLimits.stateOf(agent)} />
            )}
          </For>
        </div>
      </Match>
    </Switch>
  )
}
