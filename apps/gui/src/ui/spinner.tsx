/** Work runs and nobody knows how long. `label` says which work, for screen readers. */
export function Spinner(props: { label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={props.label}
      class="inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-900 motion-reduce:[animation-duration:6s] forced-colors:border-t-[CanvasText]"
    />
  )
}
