import logo from "@/assets/logo/agent-os-logo.svg?inline"

/** The logo of Agent OS. It is inside the script, so it also shows after Agent OS stopped. */
export function AgentOsMark(props: { size: "small" | "large" }) {
  return <img src={logo} alt="Agent OS" class={props.size === "small" ? "size-7" : "size-10"} />
}
