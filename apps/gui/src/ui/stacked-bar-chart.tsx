import {
  createTooltipController,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip"
import { createSignal, For, Show } from "solid-js"
import { barHasLabel, type ChartScale, chartScaleTo } from "./chart-scale.ts"

/** The colors of the parts, from the bottom of a bar to its top. A fourth part needs a new check. */
const PART_COLORS = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4"] as const

const colorOfPart = (index: number) => PART_COLORS[index] ?? "bg-zinc-400"

export interface ChartBar {
  /** The whole name, such as "Sat, Dec 26". */
  readonly name: string
  /** The short name under the bar, such as "Dec 26". */
  readonly label: string
  /** One amount for each part of the chart, in the same order. Nothing: the amount is not known. */
  readonly amounts: ReadonlyArray<number | undefined>
}

type NameAmount = (amount: number | undefined) => string

/** The sum of the known amounts: the height of the bar. */
const sumOf = (amounts: ReadonlyArray<number | undefined>) =>
  amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)

/** Not known when the bar has only amounts that are not known. */
const totalOf = (amounts: ReadonlyArray<number | undefined>) =>
  sumOf(amounts) === 0 && amounts.includes(undefined) ? undefined : sumOf(amounts)

/** The parts that the bar has, with their place in the chart. */
const partsOf = (bar: ChartBar, partNames: ReadonlyArray<string>) =>
  partNames
    .map((name, index) => ({ name, index, amount: bar.amounts[index] }))
    .filter(({ amount }) => amount !== 0)

const percentOf = (amount: number, whole: number) => `${whole === 0 ? 0 : (100 * amount) / whole}%`

/** The keyboard is on one bar at a time: Tab enters the chart once, the arrow keys move in it. */
function createKeyboardPlace(barCount: () => number) {
  const [focusedBar, setFocusedBar] = createSignal<number>()
  const bars: Array<HTMLElement> = []
  const lastBar = () => barCount() - 1
  const currentBar = () => Math.min(focusedBar() ?? lastBar(), lastBar())
  const barAfterKey = (key: string) =>
    ({
      ArrowLeft: Math.max(0, currentBar() - 1),
      ArrowRight: Math.min(lastBar(), currentBar() + 1),
      Home: 0,
      End: lastBar(),
    })[key]
  return {
    currentBar,
    setBar: (index: number, element: HTMLElement) => {
      bars[index] = element
    },
    stayAt: (index: number) => setFocusedBar(index),
    moveWithKey: (event: KeyboardEvent) => {
      const nextBar = barAfterKey(event.key)
      if (nextBar === undefined) return
      event.preventDefault()
      bars[nextBar]?.focus()
    },
  }
}

function ScaleLines(props: { scale: ChartScale; nameAmount: (amount: number) => string }) {
  return (
    <For each={props.scale.lines}>
      {(amount) => (
        <div
          class="absolute inset-x-0 flex h-0 items-center"
          style={{ bottom: percentOf(amount, props.scale.top) }}
        >
          <span class="w-14 shrink-0 pr-3 text-right text-xs text-zinc-500 tabular-nums">
            {props.nameAmount(amount)}
          </span>
          <span class={["h-px grow", amount === 0 ? "bg-zinc-300" : "bg-zinc-100"]} />
        </div>
      )}
    </For>
  )
}

function BarParts(props: { amounts: ChartBar["amounts"]; top: number }) {
  // Shares, because CSS leaves a part of the bar empty when the grow factors add up to less than 1.
  const shareOf = (amount: number) => amount / sumOf(props.amounts)
  return (
    <span
      class="flex w-3/4 max-w-6 flex-col-reverse gap-0.5 overflow-hidden rounded-t"
      style={{ height: percentOf(sumOf(props.amounts), props.top) }}
    >
      <For each={props.amounts} keyed={false}>
        {(amount, index) => (
          <Show when={amount()}>
            {(knownAmount) => (
              <span
                class={["min-h-px", colorOfPart(index)]}
                style={{ "flex-grow": shareOf(knownAmount()) }}
              />
            )}
          </Show>
        )}
      </For>
    </span>
  )
}

function BarDetails(props: {
  bar: ChartBar
  parts: ReadonlyArray<string>
  nameAmount: NameAmount
}) {
  return (
    <span class="flex min-w-48 flex-col gap-2">
      <span class="flex justify-between gap-6 font-medium text-zinc-900">
        <span>{props.bar.name}</span>
        <span class="tabular-nums">{props.nameAmount(totalOf(props.bar.amounts))}</span>
      </span>
      <For each={partsOf(props.bar, props.parts)}>
        {({ name, index, amount }) => (
          <span class="flex items-center gap-2 text-zinc-600">
            <span class={["h-0.5 w-3 rounded-full", colorOfPart(index)]} />
            <span class="grow">{name}</span>
            <span class="text-zinc-900 tabular-nums">{props.nameAmount(amount)}</span>
          </span>
        )}
      </For>
    </span>
  )
}

/** The name and the whole amount of each part of a `StackedBarChart`, in the order of its colors. */
export function ChartLegend(props: {
  parts: ReadonlyArray<{ readonly name: string; readonly amount: string }>
}) {
  return (
    <ul class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      <For each={props.parts}>
        {(part, index) => (
          <li class="flex items-center gap-2">
            <span class={["size-2.5 rounded-xs", colorOfPart(index())]} />
            <span class="text-zinc-600">{part.name}</span>
            <span class="font-medium">{part.amount}</span>
          </li>
        )}
      </For>
    </ul>
  )
}

/**
 * How an amount changes over time, one bar for each day or month, and what each bar is made of (at
 * most three parts). Hover or focus shows the amounts of a bar, and each bar says them to a screen
 * reader. Put a `ChartLegend` with the same parts beside it.
 */
export function StackedBarChart(props: {
  label: string
  parts: ReadonlyArray<string>
  bars: ReadonlyArray<ChartBar>
  /** 1 for things that have no halves, such as tokens. */
  smallestStep?: number
  nameAmount: NameAmount
  /** The amounts at the left, whose lines are `step` apart. */
  nameScaleAmount: (amount: number, step: number) => string
}) {
  const barDetails = createTooltipController<number>()
  const keyboardPlace = createKeyboardPlace(() => props.bars.length)
  const scale = () =>
    chartScaleTo(Math.max(0, ...props.bars.map((bar) => sumOf(bar.amounts))), props.smallestStep)
  const barInWords = (bar: ChartBar) =>
    [
      `${bar.name}: ${props.nameAmount(totalOf(bar.amounts))}`,
      ...partsOf(bar, props.parts).map(({ name, amount }) => `${name} ${props.nameAmount(amount)}`),
    ].join(", ")
  return (
    <figure aria-label={props.label} class="relative h-64 pt-2 pb-7">
      <div class="relative h-full">
        <div aria-hidden="true">
          <ScaleLines
            scale={scale()}
            nameAmount={(amount) => props.nameScaleAmount(amount, scale().step)}
          />
        </div>
        <div class="absolute inset-y-0 right-0 left-14 flex">
          <For each={props.bars} keyed={false}>
            {(bar, index) => (
              <TooltipTrigger
                controller={barDetails}
                payload={index}
                role="img"
                aria-label={barInWords(bar())}
                tabindex={keyboardPlace.currentBar() === index ? 0 : -1}
                ref={(element: HTMLElement) => keyboardPlace.setBar(index, element)}
                onFocus={() => keyboardPlace.stayAt(index)}
                onKeyDown={(event: KeyboardEvent) => keyboardPlace.moveWithKey(event)}
                class="focus-ring relative flex h-full min-w-0 grow basis-0 items-end justify-center rounded-t hover:bg-zinc-900/5"
              >
                <BarParts amounts={bar().amounts} top={scale().top} />
                <Show when={barHasLabel(index, props.bars.length)}>
                  <span class="absolute top-full pt-2 text-xs whitespace-nowrap text-zinc-500">
                    {bar().label}
                  </span>
                </Show>
              </TooltipTrigger>
            )}
          </For>
        </div>
      </div>
      <Tooltip controller={barDetails} delay={0}>
        <TooltipContent<number>
          side="top"
          sideOffset={6}
          class="z-50 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-xs leading-4 shadow-lg"
        >
          {(state) => (
            <Show when={props.bars[state.payload ?? 0]}>
              {(bar) => (
                <BarDetails bar={bar()} parts={props.parts} nameAmount={props.nameAmount} />
              )}
            </Show>
          )}
        </TooltipContent>
      </Tooltip>
    </figure>
  )
}
