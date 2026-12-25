function RunAgentOsOpen() {
  return (
    <p class="text-base text-zinc-500">
      Run <code class="font-mono">agent-os open</code> in a terminal. It opens this page with a new
      sign-in.
    </p>
  )
}

function CenteredMessage(props: { title: string }) {
  return (
    <main class="mx-auto max-w-xl px-8 pt-30">
      <h1 class="mb-2 text-3xl font-semibold tracking-tight">{props.title}</h1>
      <RunAgentOsOpen />
    </main>
  )
}

export function SignInNeededPage() {
  return <CenteredMessage title="Connect to Agent OS" />
}

export function ConnectionLostPage() {
  return <CenteredMessage title="The daemon stopped answering" />
}
