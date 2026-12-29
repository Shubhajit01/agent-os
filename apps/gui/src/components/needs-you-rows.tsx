import { For, Show } from "solid-js"
import { Button } from "@/ui/button.tsx"
import { LinkStack, LinkStackRow } from "@/ui/link-stack.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/** One thing that waits for the user, as a row above the box on a project's Home. A press opens `href`. */
export interface NeedsYouItem {
  readonly key: string
  /** What it waits for, in a few words: "Waits for your answer". */
  readonly whatItWaitsFor: string
  readonly title: string
  readonly href: string
  /** What the row asks about, shown in full. Only for a row with `answers`. */
  readonly detail?: string | undefined
  /** Buttons that answer it in the row. The row still opens `href`. */
  readonly answers?: ReadonlyArray<{ readonly label: string; readonly press: () => void }>
}

/** The most rows a project's Home shows. The rest is behind one more row. */
const MOST_NEEDS_YOU_ROWS = 2

/** A press on the row opens the place where the user acts. A tool call is also answered here. */
function NeedsYouRow(props: { item: NeedsYouItem }) {
  const waitsFor = () => (
    <span class="ml-auto shrink-0 text-xs font-medium text-amber-700">
      {props.item.whatItWaitsFor}
    </span>
  )
  return (
    <Show
      when={props.item.answers}
      fallback={
        <LinkStackRow href={props.item.href}>
          <span class="min-w-0 truncate text-zinc-800">{props.item.title}</span>
          {waitsFor()}
        </LinkStackRow>
      }
    >
      {(answers) => (
        <LinkStackRow
          href={props.item.href}
          actions={
            <For each={answers()} keyed={(answer) => answer.label}>
              {(answer) => <Button onClick={() => answer().press()}>{answer().label}</Button>}
            </For>
          }
        >
          <span class="flex min-w-0 flex-col gap-0.5">
            <span class="text-xs font-medium text-amber-700">{props.item.whatItWaitsFor}</span>
            <span class="wrap-anywhere text-zinc-800">{props.item.title}</span>
            <Show when={props.item.detail !== props.item.title && props.item.detail}>
              {(detail) => (
                <span class="font-mono text-xs break-all text-zinc-500">{detail()}</span>
              )}
            </Show>
          </span>
        </LinkStackRow>
      )}
    </Show>
  )
}

/** Up to two things that wait for the user, one row each, and a row that opens the rest. */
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
          {(item) => <NeedsYouRow item={item()} />}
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
