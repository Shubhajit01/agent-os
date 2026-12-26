import type { JSX } from "@solidjs/web"

/** A gray shape in the place of content that loads. `class` gives the size of that content. */
export function Skeleton(props: { class: string }) {
  return (
    <div
      aria-hidden="true"
      class={["late-appearance animate-pulse rounded-lg bg-zinc-100", props.class]}
    />
  )
}

/** Holds the `Skeleton` shapes of one part of the page; a screen reader hears only `label`. */
export function LoadingPlaceholder(props: {
  label: string
  class?: string
  children: JSX.Element
}) {
  return (
    <div role="status" aria-label={props.label} class={props.class}>
      {props.children}
    </div>
  )
}
