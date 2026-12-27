import type { JSX } from "@solidjs/web"

/**
 * A small card that opens a page, such as a thing that waits for the user. The card is the link,
 * so its text is the link's name. It has a fixed size, so cards side by side line up.
 */
export function CardLink(props: { href: string; class?: string; children: JSX.Element }) {
  return (
    <a
      href={props.href}
      class={[
        "flex h-24 w-60 flex-col gap-1.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-3.5 text-left shadow-xs transition-colors hover:border-zinc-300 hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900",
        props.class,
      ]}
    >
      {props.children}
    </a>
  )
}
