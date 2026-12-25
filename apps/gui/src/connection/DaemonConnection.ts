import { DaemonGuiServedRpcs } from "@agent-os/protocol"
import { Effect, Exit, Layer, Schema, Scope } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { readSignInCodeFromFragment, rpcWebSocketAddress } from "./signInAddress.ts"

export type DaemonClient = RpcClient.FromGroup<
  typeof DaemonGuiServedRpcs,
  RpcClientError.RpcClientError
>

/** Where the page is in connecting to the daemon. */
export type ConnectionState =
  | { readonly _tag: "Connecting" }
  | { readonly _tag: "Connected"; readonly daemon: DaemonClient }
  | { readonly _tag: "SignInNeeded" }
  | { readonly _tag: "ConnectionLost" }

/** What the connection needs from the browser, so a test can give its own. */
export interface BrowserPage {
  readonly origin: string
  readonly fragment: string
  readonly sessionStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">
  readonly clearFragment: () => void
  readonly postJson: (path: string, body: unknown) => Promise<{ status: number; json: unknown }>
}

const SESSION_TOKEN_KEY = "agent-os.session-token"

class SignInRefused extends Schema.TaggedError<SignInRefused>()("SignInRefused", {}) {}

const SessionAnswer = Schema.Struct({ token: Schema.NonEmptyString })

const exchangeCodeForSessionToken = (page: BrowserPage, code: string) =>
  Effect.gen(function* () {
    const answer = yield* Effect.tryPromise({
      try: () => page.postJson("/session", { code }),
      catch: () => new SignInRefused(),
    })
    if (answer.status !== 200) return yield* new SignInRefused()
    const { token } = yield* Schema.decodeUnknownEffect(SessionAnswer)(answer.json).pipe(
      Effect.mapError(() => new SignInRefused()),
    )
    return token
  })

/**
 * The session token to connect with: a fresh one for a sign-in code in the address (then the code
 * leaves the address), else the one this tab saved before.
 */
const findSessionToken = (page: BrowserPage) =>
  Effect.gen(function* () {
    const code = readSignInCodeFromFragment(page.fragment)
    if (code === undefined) {
      const savedToken = page.sessionStorage.getItem(SESSION_TOKEN_KEY)
      return savedToken === null ? yield* new SignInRefused() : savedToken
    }
    page.clearFragment()
    const token = yield* exchangeCodeForSessionToken(page, code)
    page.sessionStorage.setItem(SESSION_TOKEN_KEY, token)
    return token
  })

/** The RPC client over the WebSocket. The socket and the client live until `scope` closes. */
const openDaemonClient = (page: BrowserPage, sessionToken: string, scope: Scope.Scope) =>
  Effect.gen(function* () {
    const webSocketProtocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
      Layer.provide(RpcSerialization.layerJson),
      Layer.provide(Socket.layerWebSocket(rpcWebSocketAddress(page.origin, sessionToken))),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
    )
    const protocol = yield* Layer.buildWithScope(webSocketProtocol, scope)
    return yield* RpcClient.make(DaemonGuiServedRpcs).pipe(
      Effect.provideContext(protocol),
      Scope.provide(scope),
    )
  })

/**
 * Connects the page to the daemon and reports each state. The connection lives until `scope`
 * closes. A refused token is forgotten, so the next load asks for `agent-os open` again.
 */
export const connectToDaemon = (
  page: BrowserPage,
  reportState: (state: ConnectionState) => void,
  scope: Scope.Scope,
) =>
  Effect.gen(function* () {
    reportState({ _tag: "Connecting" })
    const sessionToken = yield* findSessionToken(page)
    const daemon = yield* openDaemonClient(page, sessionToken, scope)
    yield* daemon["daemon.status"]().pipe(
      Effect.tapError(() => Effect.sync(() => page.sessionStorage.removeItem(SESSION_TOKEN_KEY))),
      Effect.mapError(() => new SignInRefused()),
    )
    reportState({ _tag: "Connected", daemon })
  }).pipe(
    Effect.catchTag("SignInRefused", () =>
      Effect.sync(() => reportState({ _tag: "SignInNeeded" })),
    ),
    Effect.onExit((exit) =>
      Exit.isFailure(exit)
        ? Effect.sync(() => reportState({ _tag: "ConnectionLost" }))
        : Effect.void,
    ),
  )
