export function SignInNeededPage(props: { connectionLost: boolean }) {
  return (
    <main class="page page-centered">
      <h1>{props.connectionLost ? "The daemon stopped answering" : "Connect to Agent OS"}</h1>
      <p class="page-quiet">
        Run <code>agent-os open</code> in a terminal. It opens this page with a new sign-in.
      </p>
    </main>
  )
}
