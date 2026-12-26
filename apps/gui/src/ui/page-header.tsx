import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"
import { InfoTip } from "./info-tip.tsx"

/**
 * The top of a page: its title, an optional `InfoTip` about the page, and at the right the
 * page's one main action. `lead` is a subheading that adds information the title does not give.
 */
export function PageHeader(props: {
  title: string
  info?: string
  lead?: JSX.Element
  actions?: JSX.Element
  /** For a page that is one centered card. */
  isCentered?: boolean
}) {
  return (
    <div
      class={[
        "flex flex-wrap items-end gap-4",
        props.isCentered ? "justify-center" : "justify-between",
      ]}
    >
      <div class={["flex flex-col gap-2", props.isCentered && "items-center text-center"]}>
        <div class="flex items-center gap-2">
          <h1 class="text-3xl font-semibold tracking-tight">{props.title}</h1>
          <Show when={props.info}>{(info) => <InfoTip label={props.title} text={info()} />}</Show>
        </div>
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
