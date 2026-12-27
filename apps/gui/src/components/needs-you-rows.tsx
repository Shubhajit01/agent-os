import { For, Show } from "solid-js"
import { LinkStack, LinkStackRow } from "@/ui/link-stack.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/** One thing that waits for the user, as a row above the box on a project's Home. A press opens `href`. */
export interface NeedsYouItem {
  readonly key: string
  /** What it waits for, in a few words: "Waits for your answer". */
  readonly whatItWaitsFor: string
  readonly title: string
  readonly href: string
}

/** The most rows a project's Home shows. The rest is behind one more row. */
const MOST_NEEDS_YOU_ROWS = 2

/**
 * Up to two things that wait for the user, one row each, and a row that opens the rest. Each row
 * only opens the place where the user acts; nothing is answered here.
 */
export function NeedsYouRows(props: {
  items: ReadonlyArray<NeedsYouItem>
  /** Where the row for the rest goes. */
  moreHref: string
}) {
  const shownItems = () => props.items.slice(0, MOST_NEEDS_YOU_ROWS)
  const hiddenCount = () => props.items.length - shownItems().length
  return (
    <Show when={props.items.length > 0}>
      <LinkStack label="Needs you">
        <For each={shownItems()} keyed={(item) => item.key}>
          {(item) => (
            <LinkStackRow href={item().href}>
              <span class="min-w-0 truncate text-zinc-800">{item().title}</span>
              <span class="ml-auto shrink-0 text-xs font-medium text-amber-700">
                {item().whatItWaitsFor}
              </span>
            </LinkStackRow>
          )}
        </For>
        <Show when={hiddenCount() > 0}>
          <LinkStackRow href={props.moreHref}>
            <span class="text-zinc-500">{hiddenCount()} more</span>
            <span class="ml-auto text-zinc-400">
              <SolarIcon name="chevron-right" size={16} />
            </span>
          </LinkStackRow>
        </Show>
      </LinkStack>
    </Show>
  )
}
