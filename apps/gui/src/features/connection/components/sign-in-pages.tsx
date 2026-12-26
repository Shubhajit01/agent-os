import { PageHeader } from "@/ui/page-header.tsx"

function OpenAgentOsAgainPage(props: { title: string }) {
  return (
    <main class="mx-auto max-w-xl px-8 pt-30">
      <PageHeader
        title={props.title}
        lead={
          <>
            Run <code class="font-mono">agent-os open</code> in a terminal. It opens this page with
            a new sign-in.
          </>
        }
      />
    </main>
  )
}

export function SignInNeededPage() {
  return <OpenAgentOsAgainPage title="Connect to Agent OS" />
}

/** While the daemon restarts: the page connects again on its own. */
export function RestartingPage() {
  return (
    <main class="mx-auto max-w-xl px-8 pt-30" aria-busy="true">
      <PageHeader title="Restarting Agent OS" />
    </main>
  )
}

export function ConnectionLostPage() {
  return <OpenAgentOsAgainPage title="Agent OS stopped" />
}
