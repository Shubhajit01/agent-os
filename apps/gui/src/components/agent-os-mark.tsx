/** The logo of Agent OS. */
export function AgentOsMark(props: { size: "small" | "large" }) {
  return (
    <span
      class={[
        "flex items-center justify-center rounded-lg bg-brand",
        props.size === "small" ? "size-6" : "size-8",
      ]}
      role="img"
      aria-label="Agent OS"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        class={["stroke-white stroke-[2.8]", props.size === "small" ? "size-4" : "size-5"]}
        stroke-linecap="round"
      >
        <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />
      </svg>
    </span>
  )
}
