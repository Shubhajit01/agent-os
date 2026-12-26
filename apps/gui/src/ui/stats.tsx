import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"
import { InfoTip } from "./info-tip.tsx"

/** A row of `Stat`s: the few numbers that a page is about. */
export function Stats(props: { children: JSX.Element }) {
  return <dl class="flex flex-wrap gap-x-16 gap-y-6">{props.children}</dl>
}

/** One number with its name. `info` explains what it counts. */
export function Stat(props: { name: string; value: string; info?: string }) {
  return (
    <div class="flex flex-col gap-1">
      <dt class="flex items-center gap-1 text-sm text-zinc-500">
        {props.name}
        <Show when={props.info}>{(info) => <InfoTip label={props.name} text={info()} />}</Show>
      </dt>
      <dd class="text-3xl font-semibold tracking-tight">{props.value}</dd>
    </div>
  )
}
