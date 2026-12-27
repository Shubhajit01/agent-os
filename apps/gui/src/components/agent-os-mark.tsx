import logo from "@/assets/logo/agent-os-logo.svg?inline"

/** The logo of Agent OS. It is inside the script, so it also shows after Agent OS stopped. */
export function AgentOsMark() {
  return <img src={logo} alt="Agent OS" class="size-10" />
}

/** The logo with the name beside it, close together, for the top of the sidebar. */
export function AgentOsLogoWithName() {
  return (
    <span class="flex items-center gap-2">
      <img src={logo} alt="" class="size-7" />
      <span class="text-base font-semibold tracking-tight text-zinc-900">Agent OS</span>
    </span>
  )
}

/** The logo in soft gray, only to decorate a page with nothing on it yet. */
export function QuietAgentOsMark() {
  return <img src={logo} alt="" class="size-16 opacity-30 grayscale" />
}
