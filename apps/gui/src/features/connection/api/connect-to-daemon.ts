import type { SetupStatus } from "@agent-os/domain"
import { DaemonGuiServedRpcs, type DaemonStatus } from "@agent-os/protocol"
import { DateTime, Effect, Exit, Layer, Schedule, Schema, Scope } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { readSignInCodeFromFragment, rpcWebSocketAddress } from "./sign-in-address.ts"

/** A setup status that still waits for the user: the daemon runs in setup mode. */
export type SetupStatusBeforeReady = Exclude<SetupStatus, { readonly _tag: "Ready" }>

/** Where the page is in connecting to the daemon. */
export type ConnectionState =
  | { readonly _tag: "Connecting" }
  /** `restartDaemon` is `daemon.restartInSameProcess`: the page shows `Restarting`, then connects again. */
  | {
      readonly _tag: "Connected"
      readonly daemon: DaemonClient
      readonly restartDaemon: () => void
    }
  /**
   * The daemon runs in setup mode: no home folder yet, or one that Agent OS did not make.
   * `acceptSetup` is the user's yes (`setup.accept`, which adopts the folder when the page showed
   * `HomeNotOurs`); the page then waits for the full daemon in `FinishingSetup`.
   */
  | {
      readonly _tag: "SetupNeeded"
      readonly status: SetupStatusBeforeReady
      readonly acceptSetup: () => void
    }
  | { readonly _tag: "FinishingSetup" }
  /** The user asked for a restart: the page waits for the daemon's next run, on the same port. */
  | { readonly _tag: "Restarting" }
  | { readonly _tag: "SignInNeeded" }
  | { readonly _tag: "ConnectionLost" }

/** What the connection needs from the browser, so a test can give its own. */
export interface BrowserPage {
  readonly origin: string
  readonly fragment: string
  readonly sessionStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">
  readonly clearFragment: () => void
  /** Puts the page on another address of the app, before the screens show. */
  readonly goToPath: (path: string) => void
  readonly postJson: (path: string, body: unknown) => Promise<{ status: number; json: unknown }>
}

const SESSION_TOKEN_KEY = "agent-os.session-token"

class SignInRefused extends Schema.TaggedError<SignInRefused>()("SignInRefused", {}) {}

class FullDaemonNotReachedYet extends Schema.TaggedError<FullDaemonNotReachedYet>()(
  "FullDaemonNotReachedYet",
  {},
) {}

/** How often, and how long, the page tries to reach the full daemon after the yes or a restart. */
const FULL_DAEMON_RETRY = Schedule.max([Schedule.spaced("250 millis"), Schedule.recurs(80)])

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

/** The same socket, but `reportClosed` runs when a read fails because the socket closed. */
const reportWhenSocketCloses = (reportClosed: () => void) =>
  Layer.effect(
    Socket.Socket,
    Effect.gen(function* () {
      const socket = yield* Socket.Socket
      return Socket.Socket.of({
        ...socket,
        reader: Effect.map(socket.reader, (reader) => ({
          ...reader,
          pull: reader.pull.pipe(Effect.tapError(() => Effect.sync(reportClosed))),
        })),
      })
    }),
  )

/**
 * The RPC client over the WebSocket. The socket and the client live until `scope` closes.
 * `reportClosed` runs when the daemon closes the socket.
 */
const openDaemonClient = (
  page: BrowserPage,
  sessionToken: string,
  scope: Scope.Scope,
  reportClosed: () => void,
) =>
  Effect.gen(function* () {
    const webSocketProtocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
      Layer.provide(RpcSerialization.layerJson),
      Layer.provide(reportWhenSocketCloses(reportClosed)),
      Layer.provide(Socket.layerWebSocket(rpcWebSocketAddress(page.origin, sessionToken))),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
    )
    const protocol = yield* Layer.buildWithScope(webSocketProtocol, scope)
    return yield* RpcClient.make(DaemonGuiServedRpcs).pipe(
      Effect.provideContext(protocol),
      Scope.provide(scope),
    )
  })

/** The setup status, or `SignInRefused` (the saved token is forgotten) when the daemon refuses it. */
const askSetupStatus = (page: BrowserPage, daemon: DaemonClient) =>
  daemon["setup.status"]().pipe(
    Effect.tapError(() => Effect.sync(() => page.sessionStorage.removeItem(SESSION_TOKEN_KEY))),
    Effect.mapError(() => new SignInRefused()),
  )

/** A daemon client and the scope its socket lives in. */
interface OpenDaemonClient {
  readonly daemon: DaemonClient
  readonly clientScope: Scope.Closeable
}

/**
 * One try to reach the full daemon after setup or a restart, in a scope of its own that closes if
 * the try fails. The daemon before can still answer for a moment: the setup daemon says `Ready`
 * but has no `daemon.status`, which the RPC client reports as a defect, and the run before a
 * restart has its own start time (`isTheNewRun`). So every failure becomes
 * `FullDaemonNotReachedYet`, which the caller retries.
 */
const connectToFullDaemonOnce = (
  page: BrowserPage,
  sessionToken: string,
  scope: Scope.Scope,
  reportClosed: () => void,
  isTheNewRun: (status: DaemonStatus) => boolean = () => true,
) =>
  Effect.gen(function* () {
    const attemptScope = yield* Scope.fork(scope)
    return yield* Effect.gen(function* () {
      const daemon = yield* openDaemonClient(page, sessionToken, attemptScope, reportClosed)
      const status = yield* daemon["setup.status"]().pipe(Effect.timeout("2 seconds"))
      if (status._tag !== "Ready") return yield* new FullDaemonNotReachedYet()
      const daemonStatus = yield* daemon["daemon.status"]().pipe(Effect.timeout("2 seconds"))
      if (!isTheNewRun(daemonStatus)) return yield* new FullDaemonNotReachedYet()
      return { daemon, clientScope: attemptScope } satisfies OpenDaemonClient
    }).pipe(
      Effect.onError(() => Scope.close(attemptScope, Exit.void)),
      Effect.catchCause(() => Effect.fail(new FullDaemonNotReachedYet())),
    )
  })

/**
 * Reports each state and keeps the last one, so a closed socket is judged by the state: it is
 * `ConnectionLost`, except in `FinishingSetup` and `Restarting`, where the daemon before closes
 * its socket on purpose and failed tries close theirs.
 */
const keepLastReportedState = (reportState: (state: ConnectionState) => void) => {
  let lastReported: ConnectionState = { _tag: "Connecting" }
  const report = (state: ConnectionState) => {
    lastReported = state
    reportState(state)
  }
  return {
    report,
    reportSocketClosed: () => {
      if (lastReported._tag !== "FinishingSetup" && lastReported._tag !== "Restarting") {
        report({ _tag: "ConnectionLost" })
      }
    },
  }
}

type ConnectionStateReporter = ReturnType<typeof keepLastReportedState>

/** Where the tab goes once the full daemon answers after the yes: the rest of setup. */
const PAGE_AFTER_THE_HOME_FOLDER = "/setup"

/**
 * The user's yes: `setup.accept`, then the full daemon, which starts in the same process on the
 * same port, so the tab keeps its session token. The setup daemon's client closes with
 * `setupDaemonScope`, before the tab reports `Connected`, so it never connects again.
 */
const finishSetup = (
  setupStatus: SetupStatusBeforeReady,
  page: BrowserPage,
  sessionToken: string,
  setupDaemon: DaemonClient,
  setupDaemonScope: Scope.Closeable,
  reporter: ConnectionStateReporter,
  scope: Scope.Scope,
  reportConnected: (client: OpenDaemonClient) => void,
) =>
  Effect.gen(function* () {
    reporter.report({ _tag: "FinishingSetup" })
    yield* setupDaemon["setup.accept"]({ adoptExisting: setupStatus._tag === "HomeNotOurs" })
    const fullDaemon = yield* connectToFullDaemonOnce(
      page,
      sessionToken,
      scope,
      reporter.reportSocketClosed,
    ).pipe(Effect.retry(FULL_DAEMON_RETRY))
    yield* Scope.close(setupDaemonScope, Exit.void)
    page.goToPath(PAGE_AFTER_THE_HOME_FOLDER)
    reportConnected(fullDaemon)
  }).pipe(Effect.catch(() => Effect.sync(() => reporter.report({ _tag: "ConnectionLost" }))))

/**
 * `daemon.restartInSameProcess`, then the daemon's next run in the same process, on the same port, so the tab
 * keeps its session token. The next run is the one with another start time. The client before
 * closes once the new one answers.
 */
const restartDaemon = (
  page: BrowserPage,
  sessionToken: string,
  clientBefore: OpenDaemonClient,
  reporter: ConnectionStateReporter,
  scope: Scope.Scope,
  reportConnected: (client: OpenDaemonClient) => void,
) =>
  Effect.gen(function* () {
    const runBefore = yield* clientBefore.daemon["daemon.status"]()
    reporter.report({ _tag: "Restarting" })
    yield* clientBefore.daemon["daemon.restartInSameProcess"]()
    const nextRun = yield* connectToFullDaemonOnce(
      page,
      sessionToken,
      scope,
      reporter.reportSocketClosed,
      (status) => !DateTime.Equivalence(status.startedAt, runBefore.startedAt),
    ).pipe(Effect.retry(FULL_DAEMON_RETRY))
    yield* Scope.close(clientBefore.clientScope, Exit.void)
    reportConnected(nextRun)
  }).pipe(Effect.catch(() => Effect.sync(() => reporter.report({ _tag: "ConnectionLost" }))))

/**
 * Connects the page to the daemon and reports each state, also `ConnectionLost` when the daemon
 * closes the socket later. It asks `setup.status` first: a daemon in setup mode gives
 * `SetupNeeded`, whose yes hands over to the full daemon. The connection lives until `scope`
 * closes. A refused token is forgotten, so the next load asks for `agent-os open` again.
 */
export const connectToDaemon = (
  page: BrowserPage,
  reportState: (state: ConnectionState) => void,
  scope: Scope.Scope,
) => {
  const reporter = keepLastReportedState(reportState)
  return Effect.gen(function* () {
    reporter.report({ _tag: "Connecting" })
    const sessionToken = yield* findSessionToken(page)
    const reportConnected = (client: OpenDaemonClient) =>
      reporter.report({
        _tag: "Connected",
        daemon: client.daemon,
        restartDaemon: () => {
          Effect.runFork(
            Effect.forkIn(
              restartDaemon(page, sessionToken, client, reporter, scope, reportConnected),
              scope,
            ),
          )
        },
      })
    const firstClientScope = yield* Scope.fork(scope)
    const daemon = yield* openDaemonClient(
      page,
      sessionToken,
      firstClientScope,
      reporter.reportSocketClosed,
    )
    const setupStatus = yield* askSetupStatus(page, daemon)
    if (setupStatus._tag !== "Ready") {
      reporter.report({
        _tag: "SetupNeeded",
        status: setupStatus,
        acceptSetup: () => {
          Effect.runFork(
            Effect.forkIn(
              finishSetup(
                setupStatus,
                page,
                sessionToken,
                daemon,
                firstClientScope,
                reporter,
                scope,
                reportConnected,
              ),
              scope,
            ),
          )
        },
      })
      return
    }
    yield* daemon["daemon.status"]().pipe(Effect.mapError(() => new SignInRefused()))
    reportConnected({ daemon, clientScope: firstClientScope })
  }).pipe(
    Effect.catchTag("SignInRefused", () =>
      Effect.sync(() => reporter.report({ _tag: "SignInNeeded" })),
    ),
    Effect.onExit((exit) =>
      Exit.isFailure(exit)
        ? Effect.sync(() => reporter.report({ _tag: "ConnectionLost" }))
        : Effect.void,
    ),
  )
}
