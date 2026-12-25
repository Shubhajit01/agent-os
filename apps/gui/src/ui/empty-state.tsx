import type { JSX } from "@solidjs/web"

/** In the place of an empty list: what comes here, and the button that starts it. */
export function EmptyState(props: {
  icon?: JSX.Element
  title: string
  text: string
  action?: JSX.Element
}) {
  return (
    <div class="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-zinc-200 px-8 py-12 text-center">
      <span class="text-zinc-400">{props.icon}</span>
      <div class="flex max-w-100 flex-col gap-1">
        <p class="text-base font-medium">{props.title}</p>
        <p class="text-sm text-zinc-600">{props.text}</p>
      </div>
      {props.action}
    </div>
  )
}
