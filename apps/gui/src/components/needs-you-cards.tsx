import { For, Show } from "solid-js"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/** One thing that waits for the user, as a card on a project's Home. A press opens `href`. */
export interface NeedsYouItem {
  readonly key: string
  /** What it waits for, in a few words: "Waits for your answer". */
  readonly whatItWaitsFor: string
  readonly title: string
  readonly href: string
}

/** The most cards a project's Home shows. The rest is behind one more card. */
export const MOST_NEEDS_YOU_CARDS = 2

const CARD_LOOK =
  "flex h-24 w-60 flex-col gap-1.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-3.5 text-left shadow-xs transition-colors hover:border-zinc-300 hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"

function NeedsYouCard(props: { item: NeedsYouItem }) {
  return (
    <a href={props.item.href} class={CARD_LOOK}>
      <span class="text-xs font-medium text-amber-700">{props.item.whatItWaitsFor}</span>
      <span class="line-clamp-2 text-sm leading-5 text-zinc-800">{props.item.title}</span>
    </a>
  )
}

/**
 * Up to two things that wait for the user, side by side, and a card that opens the rest. Each card
 * only opens the place where the user acts; nothing is answered here.
 */
export function NeedsYouCards(props: {
  items: ReadonlyArray<NeedsYouItem>
  /** Where the card for the rest goes. */
  moreHref: string
}) {
  const shownItems = () => props.items.slice(0, MOST_NEEDS_YOU_CARDS)
  const hiddenCount = () => props.items.length - shownItems().length
  return (
    <Show when={props.items.length > 0}>
      <nav aria-label="Needs you" class="flex flex-wrap justify-center gap-3">
        <For each={shownItems()} keyed={(item) => item.key}>
          {(item) => <NeedsYouCard item={item()} />}
        </For>
        <Show when={hiddenCount() > 0}>
          <a href={props.moreHref} class={[CARD_LOOK, "justify-between"]}>
            <span class="text-xs text-zinc-500">Needs you too</span>
            <span class="flex items-center gap-1 text-sm text-zinc-800">
              Show {hiddenCount()} more
              <SolarIcon name="chevron-right" size={16} />
            </span>
          </a>
        </Show>
      </nav>
    </Show>
  )
}
