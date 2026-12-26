import { For } from "solid-js"

export interface RankedBar {
  readonly name: string
  readonly amount: number
  readonly amountInWords: string
}

/** Compares the amounts of a few named things: one bar each, in the order of `bars`. */
export function RankedBars(props: { label: string; bars: ReadonlyArray<RankedBar> }) {
  const largestAmount = () => Math.max(0, ...props.bars.map((bar) => bar.amount))
  const widthOf = (bar: RankedBar) =>
    `${largestAmount() === 0 ? 0 : (100 * bar.amount) / largestAmount()}%`
  return (
    <ul aria-label={props.label} class="flex flex-col gap-4">
      <For each={props.bars} keyed={false}>
        {(bar) => (
          <li class="flex flex-col gap-2 text-sm">
            <span class="flex justify-between gap-4">
              <span class="truncate">{bar().name}</span>
              <span class="shrink-0 font-medium tabular-nums">{bar().amountInWords}</span>
            </span>
            <span class="h-2 rounded-r bg-zinc-100">
              <span class="block h-full rounded-r bg-zinc-700" style={{ width: widthOf(bar()) }} />
            </span>
          </li>
        )}
      </For>
    </ul>
  )
}
