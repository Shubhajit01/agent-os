import type { JSX } from "@solidjs/web"
import { For } from "solid-js"

/** How far each band is moved down the same gradient, so that the bands do not line up. */
const BAND_PLACES = [
  "bg-[position:0_34%]",
  "bg-[position:0_24%]",
  "bg-[position:0_42%]",
  "bg-[position:0_30%]",
  "bg-[position:0_48%]",
  "bg-[position:0_38%]",
  "bg-[position:0_54%]",
  "bg-[position:0_44%]",
]

/**
 * A surface of soft color beside a page without the sidebar: bands of one gradient, from sky to
 * peach. It only decorates, so its content must be short. `class` gives its size and corners.
 */
export function ColorBands(props: { class?: string; children?: JSX.Element }) {
  return (
    <div class={["relative isolate overflow-hidden", props.class]}>
      <div aria-hidden="true" class="absolute inset-0 -z-10 flex">
        <For each={BAND_PLACES}>
          {(place) => <span class={["color-band h-full grow basis-0", place]} />}
        </For>
      </div>
      {props.children}
    </div>
  )
}
