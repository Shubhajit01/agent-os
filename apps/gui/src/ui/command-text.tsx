/** A command for a terminal. One press selects all of it, to copy. */
export function CommandText(props: { command: string }) {
  return (
    <code class="self-start rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs text-zinc-700 select-all">
      {props.command}
    </code>
  )
}
