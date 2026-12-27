import type { ChatTurnUpdate, RefinementTurn } from "@agent-os/domain"
import { ApiError, DaemonServedRpcs, ForgeRepoNameTaken } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { Cause, type Duration, Effect, FileSystem, Layer, Option, Stream } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { Home } from "../../device/index.ts"
import { livePidInPidFile, socketAnswers } from "../../lifecycle/index.ts"
import { DaemonClient, DaemonNotRunning, DaemonUnreachable } from "../DaemonClient.ts"

type Client = RpcClient.FromGroup<typeof DaemonServedRpcs, RpcClientError.RpcClientError>

export interface DaemonClientUnixSocketOptions {
  /** Limit for one call. Default 5 seconds. */
  readonly callTimeout?: Duration.Input
  /** Limit for the daemon to stop (its attempts too) after `daemon.shutdown`. Default 30 seconds. */
  readonly stopTimeout?: Duration.Input
  /** Limit for `forge.setup`, which can pull the Gitea image. Default 10 minutes. */
  readonly setupTimeout?: Duration.Input
  /** Limit for `project.init`, which can make a forge repo and push. Default 10 minutes. */
  readonly initTimeout?: Duration.Input
  /** Limit for `agent.add`: the daemon waits up to 30 s for the adapter's handshake. Default 1 minute. */
  readonly agentAddTimeout?: Duration.Input
  /** Limit for `requirement.chatTurn` and `requirement.plan`: one agent turn, which reads the repo. Default 10 minutes. */
  readonly chatTimeout?: Duration.Input
}

/**
 * Effect RPC client (the `effect/rpc` library) over `<home>/daemon.sock`, NDJSON frames.
 * Each call opens a connection and closes it. Commands are short, so a pool gives nothing.
 * - A socket that does not answer gives `DaemonNotRunning`, before any RPC.
 * - `ApiError` from the daemon passes through as it is: the call worked, the use case failed.
 * - Any other RPC failure or a call over its time limit gives `DaemonUnreachable`.
 */
export const makeDaemonClientUnixSocket = (options: DaemonClientUnixSocketOptions = {}) =>
  Layer.effect(
    DaemonClient,
    Effect.gen(function* () {
      const home = yield* Home
      const fs = yield* FileSystem.FileSystem
      const socketPath = home.socketPath
      const callTimeout = options.callTimeout ?? "5 seconds"
      const stopTimeout = options.stopTimeout ?? "30 seconds"
      const setupTimeout = options.setupTimeout ?? "10 minutes"
      const initTimeout = options.initTimeout ?? "10 minutes"
      const agentAddTimeout = options.agentAddTimeout ?? "1 minute"
      const agentAddWithInstallTimeout = "6 minutes"
      const chatTimeout = options.chatTimeout ?? "10 minutes"

      const unreachable = (message: string) => new DaemonUnreachable({ socketPath, message })

      const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socketPath })),
        Layer.provide(BunServices.layer),
      )

      /**
       * One call. Use-case errors (`ApiError`, `ForgeRepoNameTaken`) pass through to the caller.
       */
      const callApi = <A, E = never>(
        use: (client: Client) => Effect.Effect<A, RpcClientError.RpcClientError | E>,
        timeout: Duration.Input = callTimeout,
      ): Effect.Effect<A, DaemonNotRunning | DaemonUnreachable | ApiError | ForgeRepoNameTaken> =>
        Effect.gen(function* () {
          if (!(yield* socketAnswers(socketPath)))
            return yield* new DaemonNotRunning({ socketPath })
          return yield* Effect.gen(function* () {
            const client = yield* RpcClient.make(DaemonServedRpcs)
            // The limit is on the call itself; the scope then closes the connection.
            return yield* use(client).pipe(
              Effect.timeoutOrElse({
                duration: timeout,
                orElse: () => Effect.fail(unreachable("no reply in time")),
              }),
            )
          }).pipe(
            Effect.scoped,
            Effect.provide(protocol),
            // `ApiError` is the daemon's answer: pass it on. Any other RPC error, a defect or an
            // interrupt (the server closed the connection) all mean the same to the CLI: the
            // daemon is there, but the call did not work.
            Effect.catchCause((cause) =>
              Effect.fail(
                Option.match(Cause.findErrorOption(cause), {
                  onSome: (e): ApiError | ForgeRepoNameTaken | DaemonUnreachable =>
                    e instanceof ApiError || e instanceof ForgeRepoNameTaken
                      ? e
                      : unreachable(errorMessage(e)),
                  onNone: () => unreachable("the connection closed before the reply"),
                }),
              ),
            ),
          )
        })

      /** The turn in the last item of a chat turn's stream; the CLI shows no reply in parts. */
      const finishedTurnOf = <E>(updates: Stream.Stream<ChatTurnUpdate, E>) =>
        updates.pipe(
          Stream.runFold(
            (): RefinementTurn | undefined => undefined,
            (turn, update) => (update._tag === "ChatTurnFinished" ? update.turn : turn),
          ),
          Effect.filterOrElse(
            (turn): turn is RefinementTurn => turn !== undefined,
            () => Effect.die(new Error("the chat turn ended without ChatTurnFinished")),
          ),
        )

      /** A call whose RPC has no `ForgeRepoNameTaken`: one can only mean a wrong daemon. */
      const callApiOnly = <A>(
        use: (client: Client) => Effect.Effect<A, RpcClientError.RpcClientError | ApiError>,
        timeout?: Duration.Input,
      ) =>
        callApi(use, timeout).pipe(
          Effect.catchTag("ForgeRepoNameTaken", (e) => Effect.fail(unreachable(e._tag))),
        )

      /** A core call: its RPC has no `ApiError`, so one can only mean a wrong daemon. */
      const call = <A>(use: (client: Client) => Effect.Effect<A, RpcClientError.RpcClientError>) =>
        callApiOnly(use).pipe(
          Effect.catchTag("ApiError", (e) => Effect.fail(unreachable(e.message))),
        )

      /** One call's failure cause, as the caller sees it (see `callApi`). */
      const callErrorFromCause = (cause: Cause.Cause<unknown>): ApiError | DaemonUnreachable =>
        Option.match(Cause.findErrorOption(cause), {
          onSome: (error): ApiError | DaemonUnreachable =>
            error instanceof ApiError ? error : unreachable(errorMessage(error)),
          onNone: () => unreachable("the connection closed before the end of the stream"),
        })

      /**
       * A streamed call. No time limit: the stream is live until its end (an attempt can run for
       * long). The connection closes when the stream ends or the caller stops reading.
       */
      const callWithStreamedAnswer = <A>(
        use: (client: Client) => Stream.Stream<A, RpcClientError.RpcClientError | ApiError>,
      ): Stream.Stream<A, DaemonNotRunning | DaemonUnreachable | ApiError> =>
        Stream.unwrap(
          Effect.gen(function* () {
            if (!(yield* socketAnswers(socketPath)))
              return yield* new DaemonNotRunning({ socketPath })
            const client = yield* RpcClient.make(DaemonServedRpcs)
            return use(client)
          }),
        ).pipe(
          Stream.provide(protocol),
          // `ApiError` is the daemon's answer and `DaemonNotRunning` our own check: pass both on.
          // Anything else means the same as in `callApi`.
          Stream.catchCause((cause) => {
            const error = Cause.findErrorOption(cause)
            return Stream.fail<DaemonNotRunning | DaemonUnreachable | ApiError>(
              Option.isSome(error) && error.value instanceof DaemonNotRunning
                ? error.value
                : callErrorFromCause(cause),
            )
          }),
        )

      const daemonHoldsLock = Effect.map(
        livePidInPidFile(home.pidPath).pipe(Effect.provideService(FileSystem.FileSystem, fs)),
        (livePid) => livePid !== undefined,
      )

      /**
       * The daemon closes its socket first, then stops its attempts, and removes its pid file
       * last. A new daemon is refused while it holds the lock, so the wait ends only then.
       */
      const waitUntilStopped = Effect.gen(function* () {
        while ((yield* socketAnswers(socketPath)) || (yield* daemonHoldsLock)) {
          yield* Effect.sleep("25 millis")
        }
      }).pipe(
        Effect.timeoutOrElse({
          duration: stopTimeout,
          orElse: () => Effect.fail(unreachable("the daemon did not stop in time")),
        }),
      )

      return DaemonClient.of({
        isRunning: socketAnswers(socketPath),
        status: call((c) => c["daemon.status"]()),
        doctor: call((c) => c["daemon.doctor"]()),
        shutdown: call((c) => c["daemon.shutdown"]()).pipe(
          // A daemon that another command stops now has closed its socket, or closes it during
          // this call: wait for it to exit all the same.
          Effect.catchTags({
            DaemonNotRunning: () => Effect.void,
            DaemonUnreachable: () => Effect.void,
          }),
          Effect.andThen(waitUntilStopped),
        ),
        forgeSetup: (input) => callApiOnly((c) => c["forge.setup"](input), setupTimeout),
        forgeStatus: callApiOnly((c) => c["forge.status"]()),
        forgeDisconnect: callApiOnly((c) => c["forge.disconnect"]()),
        projectInit: (input) => callApi((c) => c["project.init"](input), initTimeout),
        projectList: callApiOnly((c) => c["project.list"]()),
        projectForget: (id) => callApiOnly((c) => c["project.forget"]({ id })),
        agentAdd: (name, launch, installAdapter) =>
          callApiOnly(
            (c) =>
              c["agent.add"]({
                name,
                ...(launch === undefined ? {} : { launch }),
                ...(installAdapter === true ? { installAdapter } : {}),
              }),
            installAdapter === true ? agentAddWithInstallTimeout : agentAddTimeout,
          ),
        agentList: callApiOnly((c) => c["agent.list"]()),
        agentRemove: (name) => callApiOnly((c) => c["agent.remove"]({ name })),
        requirementAdd: (project, text) =>
          callApiOnly((c) => c["requirement.add"]({ project, text })),
        requirementChange: (project, requirement, text) =>
          callApiOnly((c) => c["requirement.change"]({ project, requirement, text })),
        requirementCancel: (project, requirement) =>
          callApiOnly((c) => c["requirement.cancel"]({ project, requirement })),
        requirementList: (project) => callApiOnly((c) => c["requirement.list"]({ project })),
        requirementGet: (project, requirement) =>
          callApiOnly((c) => c["requirement.get"]({ project, requirement })),
        requirementChat: (project, requirement, text) =>
          callApiOnly(
            (c) => finishedTurnOf(c["requirement.chatTurn"]({ project, requirement, text })),
            chatTimeout,
          ),
        requirementMessages: (project, requirement) =>
          callApiOnly((c) => c["requirement.messages"]({ project, requirement })),
        requirementLock: (project, requirement) =>
          callApiOnly((c) => c["requirement.lock"]({ project, requirement })),
        requirementPlan: (project, requirement) =>
          callApiOnly((c) => c["requirement.plan"]({ project, requirement }), chatTimeout),
        taskList: (project) => callApiOnly((c) => c["task.list"]({ project })),
        schedulerStatus: (project) => callApiOnly((c) => c["scheduler.status"]({ project })),
        schedulerPause: (project) => callApiOnly((c) => c["scheduler.pause"]({ project })),
        schedulerResume: (project) => callApiOnly((c) => c["scheduler.resume"]({ project })),
        gitCredential: (project, task, host) =>
          callApiOnly((c) => c["task.gitCredential"]({ project, task, host })),
        settingsGet: callApiOnly((c) => c["settings.get"]({})),
        settingsSet: (key, value) => callApiOnly((c) => c["settings.set"]({ key, value })),
        taskRetry: (project, task) => callApiOnly((c) => c["task.retry"]({ project, task })),
        taskLogs: (project, task, attempt) =>
          callWithStreamedAnswer((c) =>
            c["task.logs"]({ project, task, ...(attempt === undefined ? {} : { attempt }) }),
          ),
        discussionList: (project) => callApiOnly((c) => c["discussion.list"]({ project })),
        discussionAnswer: (project, discussion, answer) =>
          callApiOnly((c) => c["discussion.answer"]({ project, discussion, answer })),
      })
    }),
  )

const errorMessage = (e: unknown): string =>
  typeof e === "object" && e !== null && "message" in e && typeof e.message === "string"
    ? e.message
    : String(e)

export const DaemonClientUnixSocket = makeDaemonClientUnixSocket()
