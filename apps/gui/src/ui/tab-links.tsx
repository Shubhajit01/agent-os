import type { JSX } from "@solidjs/web"

/**
 * Underlined tabs that are links: each tab has its own address. The router marks the tab of the open
 * address with `data-active`. They have no line of their own: the open tab's line lies on the line under
 * the `PageTop` that holds them. Every tab has the font weight of the open one, so the row does not move
 * when the user opens another tab.
 */
export function TabLinkList(props: { label: string; children: JSX.Element }) {
  return (
    <nav aria-label={props.label} class="flex flex-wrap items-end gap-6">
      {props.children}
    </nav>
  )
}

export function TabLink(props: { href: string; children: JSX.Element }) {
  return (
    <a
      href={props.href}
      class="focus-ring -mb-px flex h-10 items-center gap-2 border-b-2 border-transparent text-sm font-medium text-zinc-500 hover:text-zinc-900 data-active:border-zinc-900 data-active:text-zinc-900"
    >
      {props.children}
    </a>
  )
}
