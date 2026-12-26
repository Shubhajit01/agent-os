import type { RequirementId, SpendingTotal, TaskId } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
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

/** The amount alone, for a row or a card. Empty until an agent worked. */
export function SpentAmount(props: { on: SpentOn }) {
  const total = createSpendingOn(() => props.on)
  return (
    <Loading>
      <Show when={total()}>{(known) => <>{spentInWords(known())}</>}</Show>
    </Loading>
  )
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
  const total = createSpendingOn(() => props.on)
  return (
    <Loading>
      <Show when={total()}>{(known) => <SpentWithDetails total={known()} />}</Show>
    </Loading>
  )
}
