/** A command for a terminal. One press selects all of it, to copy. `on` is the color behind it. */
export function CommandText(props: { command: string; on?: "white" | "gray" }) {
  return (
    <code
      class={[
        "rounded-lg px-3 py-2 font-mono text-xs text-zinc-700 select-all",
        props.on === "gray" ? "bg-white" : "self-start bg-zinc-100",
      ]}
    >
      {props.command}
    </code>
  )
}
