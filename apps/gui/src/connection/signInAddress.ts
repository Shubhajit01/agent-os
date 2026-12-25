const SIGN_IN_CODE_KEY = "code"

/** The one-time sign-in code that `agent-os open` put in the address fragment, if any. */
export const readSignInCodeFromFragment = (fragment: string): string | undefined => {
  const code = new URLSearchParams(fragment.replace(/^#/, "")).get(SIGN_IN_CODE_KEY)
  return code === null || code === "" ? undefined : code
}

/** The WebSocket address of the daemon's RPC, for the page's own origin. */
export const rpcWebSocketAddress = (pageOrigin: string, sessionToken: string): string => {
  const address = new URL("/rpc", pageOrigin)
  address.protocol = address.protocol === "https:" ? "wss:" : "ws:"
  address.searchParams.set("token", sessionToken)
  return address.href
}
