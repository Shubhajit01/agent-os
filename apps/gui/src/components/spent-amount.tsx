import type { RequirementId, SpendingTotal, TaskId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { Errored, Loading, Show } from "solid-js"
import { useAgentSpending } from "@/lib/agent-spending.ts"
import { nothingIsSpent, spendingDetailsInWords, spentInWords } from "@/lib/spending-amounts.ts"
import { InfoTip } from "@/ui/info-tip.tsx"

/** What the agents used on one requirement, or on one task. */
type SpentOn = { readonly requirement: RequirementId } | { readonly task: TaskId }

const createSpendingOn = (spentOn: () => SpentOn) => {
  const spending = useAgentSpending()
  return () => {
    const on = spentOn()
    const total = "task" in on ? spending.onTask(on.task) : spending.onRequirement(on.requirement)
    return total === undefined || nothingIsSpent(total) ? undefined : total
  }
}

/** Shows nothing while the amounts load, and when they cannot be read: the screen works without them. */
function WhenSpent(props: { on: SpentOn; children: (total: SpendingTotal) => JSX.Element }) {
  const total = createSpendingOn(() => props.on)
  return (
    <Errored fallback={null}>
      <Loading>
        <Show when={total()}>{(known) => <>{props.children(known())}</>}</Show>
      </Loading>
    </Errored>
  )
}

/** The amount alone, for a row or a card. Empty until an agent worked. */
export function SpentAmount(props: { on: SpentOn }) {
  return <WhenSpent on={props.on}>{spentInWords}</WhenSpent>
}

function SpentWithDetails(props: { total: SpendingTotal }) {
  return (
    <span class="flex shrink-0 items-center gap-1 whitespace-nowrap">
      {spentInWords(props.total)} spent
      <InfoTip label="the amount" text={spendingDetailsInWords(props.total)} />
    </span>
  )
}

/** "$3.25 spent", and a tip that says what the amount is. For the one thing a screen is about. */
export function SpentAmountWithDetails(props: { on: SpentOn }) {
  return <WhenSpent on={props.on}>{(total) => <SpentWithDetails total={total} />}</WhenSpent>
}
