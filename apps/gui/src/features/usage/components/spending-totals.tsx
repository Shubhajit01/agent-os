import type { SpendingOverview, SpendingTotal } from "@agent-os/domain"
import { For, Show } from "solid-js"
import {
  averageSpending,
  costInWords,
  nothingIsSpent,
  spentInWords,
  tokensInWords,
} from "@/lib/spending-amounts.ts"
import { Stat, Stats } from "@/ui/stats.tsx"

const runsWithoutCostInWords = ({ runs, runsWithoutCost }: SpendingTotal) =>
  `${runsWithoutCost} of ${runs} runs are not in the cost: their agent gives only tokens.`

const mergedTasksInWords = (mergedTasks: number) =>
  mergedTasks === 1 ? "1 merged task" : `${mergedTasks} merged tasks`

/**
 * The whole spending of the period: money in each currency, tokens, how often agents worked, what
 * one merged task cost, and what went into failed attempts.
 */
export function SpendingTotals(props: { overview: SpendingOverview }) {
  const total = () => props.overview.total
  return (
    <div class="flex flex-col gap-4">
      <Stats>
        <For each={total().costs}>
          {({ amount, currency }) => <Stat name="Cost" value={costInWords(amount, currency)} />}
        </For>
        <Stat
          name="Tokens"
          value={tokensInWords(total().tokens)}
          info="Everything the agents read and wrote. Text that an agent reads again counts again."
        />
        <Stat
          name="Agent runs"
          value={total().runs.toLocaleString("en-US")}
          info="A run is one reply in a requirement chat, one plan, or one attempt at a task. Failed attempts count too."
        />
        <Show when={props.overview.mergedTasks > 0}>
          <Stat
            name="Each merged task"
            value={spentInWords(averageSpending(total(), props.overview.mergedTasks))}
            info={`All agent work of this period, shared by ${mergedTasksInWords(props.overview.mergedTasks)}. Chats, planning and failed attempts are in it.`}
          />
        </Show>
        <Show when={!nothingIsSpent(props.overview.failedAttempts)}>
          <Stat
            name="Failed attempts"
            value={spentInWords(props.overview.failedAttempts)}
            info="What went into attempts that failed. Attempts that were stopped are not in it. It is part of the total."
          />
        </Show>
      </Stats>
      <Show when={total().costs.length > 0}>
        <p class="text-sm text-zinc-600">
          Costs are your agents' own estimates at API prices. With a subscription, this is not what
          you pay.
        </p>
      </Show>
      <Show when={total().runsWithoutCost > 0}>
        <p class="text-sm text-zinc-600">{runsWithoutCostInWords(total())}</p>
      </Show>
    </div>
  )
}
