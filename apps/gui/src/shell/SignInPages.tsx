function RunAgentOsOpen() {
  return (
    <p class="page-quiet">
      Run <code>agent-os open</code> in a terminal. It opens this page with a new sign-in.
    </p>
  )
}

export function SignInNeededPage() {
  return (
    <main class="page page-centered">
      <h1>Connect to Agent OS</h1>
      <RunAgentOsOpen />
    </main>
  )
}

export function ConnectionLostPage() {
  return (
    <main class="page page-centered">
      <h1>The daemon stopped answering</h1>
      <RunAgentOsOpen />
    </main>
  )
}
