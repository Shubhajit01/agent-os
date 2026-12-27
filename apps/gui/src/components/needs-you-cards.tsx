import { For, Show } from "solid-js"
import { CardLink } from "@/ui/card-link.tsx"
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
          {(item) => (
            <CardLink href={item().href}>
              <span class="text-xs font-medium text-amber-700">{item().whatItWaitsFor}</span>
              <span class="line-clamp-2 text-sm leading-5 text-zinc-800">{item().title}</span>
            </CardLink>
          )}
        </For>
        <Show when={hiddenCount() > 0}>
          <CardLink href={props.moreHref} class="justify-between">
            <span class="text-xs text-zinc-500">Needs you too</span>
            <span class="flex items-center gap-1 text-sm text-zinc-800">
              Show {hiddenCount()} more
              <SolarIcon name="chevron-right" size={16} />
            </span>
          </CardLink>
        </Show>
      </nav>
    </Show>
  )
}
