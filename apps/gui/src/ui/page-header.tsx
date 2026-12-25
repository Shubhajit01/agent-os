import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"

/** The top of a page: its title, one sentence, and at the right what the user can do first. */
export function PageHeader(props: { title: string; lead?: JSX.Element; actions?: JSX.Element }) {
  return (
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="flex flex-col gap-2">
        <h1 class="text-3xl font-semibold tracking-tight">{props.title}</h1>
        <Show when={props.lead}>
          <p class="text-base text-zinc-600">{props.lead}</p>
        </Show>
      </div>
      {props.actions}
    </div>
  )
}

/** The title of a part of a page. `id` lets the part name itself with `aria-labelledby`. */
export function SectionHeading(props: { id?: string; children: JSX.Element }) {
  return (
    <h2 id={props.id} class="text-xl font-semibold tracking-tight">
      {props.children}
    </h2>
  )
}
