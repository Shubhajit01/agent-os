import type { RequirementId, SpendingTotal, TaskId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { type Accessor, Errored, For, Loading, Show } from "solid-js"
import {
  type RequirementSpending,
  type TaskSpending,
  useAgentSpending,
} from "@/lib/agent-spending.ts"
import {
  amountInWords,
  partsOfRequirementSpending,
  partsOfTaskSpending,
  type SpendingPart,
  TOKENS,
} from "@/lib/spending-amounts.ts"
import { DetailsTip, RowDetailsTip } from "@/ui/details-tip.tsx"

/** What the agents used on one requirement, or on one task. */
type UsedOn = { readonly requirement: RequirementId } | { readonly task: TaskId }

/** An amount, and the parts it is made of. */
interface UsedWithParts {
  readonly total: SpendingTotal
  readonly parts: ReadonlyArray<SpendingPart>
}

const createUsageOn = (usedOn: () => UsedOn) => {
  const spending = useAgentSpending()
  return (): UsedWithParts | undefined => {
    const on = usedOn()
    const used =
      "task" in on
        ? withTaskParts(spending.onTask(on.task))
        : withRequirementParts(spending.onRequirement(on.requirement))
    return used === undefined || used.total.tokens === 0 ? undefined : used
  }
}

const withTaskParts = (spending: TaskSpending | undefined): UsedWithParts | undefined =>
  spending && { total: spending.total, parts: partsOfTaskSpending(spending.byAttempt) }

const withRequirementParts = (
  spending: RequirementSpending | undefined,
): UsedWithParts | undefined =>
  spending && { total: spending.total, parts: partsOfRequirementSpending(spending.byWork) }

/**
 * Shows nothing while the amounts load, and when they cannot be read: the screen works without them. A new
 * amount changes the text in place, so an open tip stays open.
 */
function WhenUsed(props: { on: UsedOn; children: (used: Accessor<UsedWithParts>) => JSX.Element }) {
  const used = createUsageOn(() => props.on)
  return (
    <Errored fallback={null}>
      <Loading>
        <Show when={used()}>{(known) => props.children(known)}</Show>
      </Loading>
    </Errored>
  )
}

function TokensLine(props: { name: string; total: SpendingTotal; isTotal?: boolean }) {
  return (
    <div
      class={[
        "flex justify-between gap-3",
        props.isTotal && "mt-1 border-t border-white/20 pt-1 font-medium",
      ]}
    >
      <span class="truncate">{props.name}</span>
      <span class="shrink-0">{amountInWords(props.total.tokens, TOKENS)}</span>
    </div>
  )
}

/** Where the tokens went, part by part, and the total. */
function TokensInParts(props: { used: UsedWithParts }) {
  return (
    <div class="flex flex-col">
      <For each={props.used.parts}>
        {(part) => <TokensLine name={part.name} total={part.total} />}
      </For>
      <TokensLine name="Total" total={props.used.total} isTotal />
    </div>
  )
}

/**
 * The tokens, for a row or a card, with their parts on hover. Empty until an agent worked. Decision: no
 * money, because with a subscription a cost is not what the user pays.
 */
export function TokensUsed(props: { on: UsedOn }) {
  return (
    <WhenUsed on={props.on}>
      {(used) => (
        <RowDetailsTip details={() => <TokensInParts used={used()} />}>
          {amountInWords(used().total.tokens, TOKENS)}
        </RowDetailsTip>
      )}
    </WhenUsed>
  )
}

/** "2M tokens used", with its parts on hover or focus. For the one thing a screen is about. */
export function TokensUsedWithDetails(props: { on: UsedOn }) {
  return (
    <WhenUsed on={props.on}>
      {(used) => (
        <span class="shrink-0 whitespace-nowrap">
          <DetailsTip details={<TokensInParts used={used()} />} isFocusable>
            {amountInWords(used().total.tokens, TOKENS)} used
          </DetailsTip>
        </span>
      )}
    </WhenUsed>
  )
}
