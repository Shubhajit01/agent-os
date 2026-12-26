import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"

/** A light gray card that holds what belongs together. `top` is one line over all of it. */
export function GuideCard(props: { top?: JSX.Element; children: JSX.Element }) {
  return (
    <div class="flex flex-col gap-3 rounded-3xl bg-zinc-100/70 p-2">
      <Show when={props.top}>{(top) => <div class="px-4 pt-3">{top()}</div>}</Show>
      {props.children}
    </div>
  )
}

/** The white part of a `GuideCard`: what the user looks at or does now. */
export function GuideCardFocus(props: { children: JSX.Element }) {
  return <div class="flex flex-col gap-4 rounded-2xl bg-white p-5">{props.children}</div>
}
