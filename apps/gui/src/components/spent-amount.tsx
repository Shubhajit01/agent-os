import type { RequirementId, SpendingTotal, TaskId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { Errored, For, Loading, Show } from "solid-js"
import {
  type RequirementSpending,
  type TaskSpending,
  useAgentSpending,
} from "@/lib/agent-spending.ts"
import {
  amountInWords,
  costsInWords,
  nothingIsSpent,
  partsOfRequirementSpending,
  partsOfTaskSpending,
  type SpendingPart,
  spendingNoteInWords,
  spentInWords,
  TOKENS,
} from "@/lib/spending-amounts.ts"
import { DetailsTip } from "@/ui/details-tip.tsx"

/** What the agents used on one requirement, or on one task. */
type SpentOn = { readonly requirement: RequirementId } | { readonly task: TaskId }

/** An amount, and the parts it is made of. */
interface SpentWithParts {
  readonly total: SpendingTotal
  readonly parts: ReadonlyArray<SpendingPart>
}

const createSpendingOn = (spentOn: () => SpentOn) => {
  const spending = useAgentSpending()
  return (): SpentWithParts | undefined => {
    const on = spentOn()
    const spent =
      "task" in on
        ? withTaskParts(spending.onTask(on.task))
        : withRequirementParts(spending.onRequirement(on.requirement))
    return spent === undefined || nothingIsSpent(spent.total) ? undefined : spent
  }
}

const withTaskParts = (spending: TaskSpending | undefined): SpentWithParts | undefined =>
  spending && { total: spending.total, parts: partsOfTaskSpending(spending.byAttempt) }

const withRequirementParts = (
  spending: RequirementSpending | undefined,
): SpentWithParts | undefined =>
  spending && { total: spending.total, parts: partsOfRequirementSpending(spending.byWork) }

/** Shows nothing while the amounts load, and when they cannot be read: the screen works without them. */
function WhenSpent(props: { on: SpentOn; children: (spent: SpentWithParts) => JSX.Element }) {
  const spent = createSpendingOn(() => props.on)
  return (
    <Errored fallback={null}>
      <Loading>
        <Show when={spent()}>{(known) => <>{props.children(known())}</>}</Show>
      </Loading>
    </Errored>
  )
}

function SpendingLine(props: { name: string; total: SpendingTotal; isTotal?: boolean }) {
  return (
    <div
      class={[
        "grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3",
        props.isTotal && "mt-1 border-t border-white/20 pt-1 font-medium",
      ]}
    >
      <span class="truncate">{props.name}</span>
      <span class="text-right">{costsInWords(props.total)}</span>
      <span class="w-20 text-right text-zinc-300">{amountInWords(props.total.tokens, TOKENS)}</span>
    </div>
  )
}

/** Where the money went, part by part, with the tokens of each, the total, and what it leaves out. */
function SpendingParts(props: { spent: SpentWithParts }) {
  return (
    <div class="flex flex-col gap-2">
      <div class="flex flex-col">
        <For each={props.spent.parts}>
          {(part) => <SpendingLine name={part.name} total={part.total} />}
        </For>
        <SpendingLine name="Total" total={props.spent.total} isTotal />
      </div>
      <p class="text-zinc-300">{spendingNoteInWords(props.spent.total)}</p>
    </div>
  )
}

/** The amount alone, for a row or a card, with its parts on hover. Empty until an agent worked. */
export function SpentAmount(props: { on: SpentOn }) {
  return (
    <WhenSpent on={props.on}>
      {(spent) => (
        <DetailsTip details={<SpendingParts spent={spent} />}>
          {spentInWords(spent.total)}
        </DetailsTip>
      )}
    </WhenSpent>
  )
}

/** "$3.25 spent", with its parts on hover or focus. For the one thing a screen is about. */
export function SpentAmountWithDetails(props: { on: SpentOn }) {
  return (
    <WhenSpent on={props.on}>
      {(spent) => (
        <span class="shrink-0 whitespace-nowrap">
          <DetailsTip details={<SpendingParts spent={spent} />} isFocusable>
            {spentInWords(spent.total)} spent
          </DetailsTip>
        </span>
      )}
    </WhenSpent>
  )
}
