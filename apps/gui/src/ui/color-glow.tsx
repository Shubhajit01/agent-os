import type { JSX } from "@solidjs/web"

/**
 * A surface beside a page without the sidebar: almost white, with one warm glow from the bottom, in
 * the color of the logo. Its content must be short. `class` gives its size and corners.
 */
export function ColorGlow(props: { class?: string; children?: JSX.Element }) {
  return <div class={["color-glow", props.class]}>{props.children}</div>
}
