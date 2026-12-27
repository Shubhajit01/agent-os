import type { SpendingTotal } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { costInWords, tokensInWords } from "@/lib/spending-amounts.ts"
import { Stat, Stats } from "@/ui/stats.tsx"

const runsWithoutCostInWords = ({ runs, runsWithoutCost }: SpendingTotal) =>
  `${runsWithoutCost} of ${runs} runs are not in the cost: their agent gives only tokens.`

/** The whole spending of the period: money in each currency, tokens, and how often agents worked. */
export function SpendingTotals(props: { total: SpendingTotal }) {
  return (
    <div class="flex flex-col gap-4">
      <Stats>
        <For each={props.total.costs}>
          {({ amount, currency }) => <Stat name="Cost" value={costInWords(amount, currency)} />}
        </For>
        <Stat
          name="Tokens"
          value={tokensInWords(props.total.tokens)}
          info="Everything the agents read and wrote. Text that an agent reads again counts again."
        />
        <Stat
          name="Agent runs"
          value={props.total.runs.toLocaleString("en-US")}
          info="A run is one reply in a requirement chat, one plan, or one try at a task. Failed tries count too."
        />
      </Stats>
      <Show when={props.total.costs.length > 0}>
        <p class="text-sm text-zinc-600">
          Costs are your agents' own estimates at API prices. With a subscription, this is not what
          you pay.
        </p>
      </Show>
      <Show when={props.total.runsWithoutCost > 0}>
        <p class="text-sm text-zinc-600">{runsWithoutCostInWords(props.total)}</p>
      </Show>
    </div>
  )
}
