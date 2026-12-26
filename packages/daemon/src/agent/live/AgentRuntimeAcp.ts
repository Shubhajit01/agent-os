import {
  AGENT_PRESETS,
  type AgentAccess,
  type AgentLaunch,
  type AgentUpdate,
  launchName,
  type RequestedToolCall,
} from "@agent-os/domain"
import {
  type AuthMethod,
  type AuthMethodTerminal,
  type ClientCapabilities,
  type ClientConnection,
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type RequestPermissionResponse,
} from "@agentclientprotocol/sdk/unstable"
import {
  type Cause,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Queue,
  Ref,
  type Scope,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { VERSION } from "../../version.ts"
import { AgentAdapters } from "../AgentAdapters.ts"
import {
  AgentRuntime,
  type AgentSession,
  type PromptOptions,
  type ToolCallAnswer,
  type ToolCallAnswerer,
  type UsageRecorder,
} from "../AgentRuntime.ts"
import {
  AgentAuthRequired,
  AgentProtocolError,
  AgentSignInFailed,
  AgentStartError,
} from "../Errors.ts"
import {
  answerFromAccessAlone,
  requestedToolCallOf,
  type ToolCalls,
  toAgentUpdate,
  toPermissionResponse,
  turnResult,
  withOutputSchema,
} from "./AcpUpdates.ts"
import { NOTHING_REPORTED, type ReportedUsage, usageSoFar, withUsageOfUpdate } from "./AcpUsage.ts"

export interface AgentRuntimeAcpOptions {
  /** Time limit for `initialize` and for `session/new`. Default 30 s (a first `npx` run is slow). */
  readonly timeout?: Duration.Input
}

/** Lines of the adapter's stderr kept for `AgentStartError.reason`. */
const STDERR_LINES = 20

/** Marks a request that got no answer within its time limit. */
const TIMED_OUT = Symbol("timed out")

/** Marks a request that failed without a JSON-RPC error answer: the connection closed. */
const CLOSED = Symbol("closed")

/** The JSON-RPC code of ACP `auth_required`. */
const AUTH_REQUIRED = RequestError.authRequired().code

/** An agent's error answer in words. ACP puts the cause of an "Internal error" in `data.details`. */
const requestErrorInWords = (error: RequestError): string => {
  const { data } = error
  return typeof data === "object" &&
    data !== null &&
    "details" in data &&
    typeof data.details === "string"
    ? `${error.message}: ${data.details}`
    : error.message
}

/** The npm package to install, when the command is the adapter of a known agent. */
export const installHint = (command: string) => {
  const preset = Object.values(AGENT_PRESETS).find(
    (p) => p.launch._tag === "Acp" && p.launch.command === command,
  )
  return preset?.npmPackage === undefined ? {} : { install: `npm i -g ${preset.npmPackage}` }
}

interface Connection {
  readonly acp: ClientConnection
  /** A JSON-RPC error answer stays a `RequestError`; anything else is a start error with the stderr tail. */
  readonly request: <A>(
    what: string,
    send: () => Promise<A>,
    timeout: Duration.Input | undefined,
  ) => Effect.Effect<A, AgentStartError | RequestError>
  /** The open turn; `session/update` goes there. */
  readonly turn: Ref.Ref<Turn | undefined>
  readonly usage: SessionUsage
}

/** What the agent used in the session. Its updates count outside a turn too. */
interface SessionUsage {
  reported: ReportedUsage
  endedTurns: number
  /** Has an item when `reported` changed and is not recorded yet. */
  readonly changes: Queue.Queue<void>
}

interface Turn {
  readonly queue: Queue.Queue<AgentUpdate, AgentProtocolError | AgentAuthRequired | Cause.Done>
  /** The message text since the last tool call: the final answer when the turn ends. */
  answer: string
}

/** An ACP launch; another driver's launch is a start error (`AgentRuntimeLive` routes by tag). */
type AcpLaunch = Extract<AgentLaunch, { _tag: "Acp" }>
const acpLaunch = (launch: AgentLaunch): Effect.Effect<AcpLaunch, AgentStartError> =>
  launch._tag === "Acp"
    ? Effect.succeed(launch)
    : Effect.fail(
        new AgentStartError({
          command: launchName(launch),
          reason: `the ACP driver cannot start a ${launch._tag} agent`,
        }),
      )

/**
 * One tool call the agent waits on: ACP's request handler is a promise, so the answer goes back
 * through `reply`, while the answerer runs as an Effect in the session's scope. An answerer that
 * dies answers `Denied`, so the queue keeps answering the next calls.
 */
interface ToolCallToAnswer {
  readonly toolCall: RequestedToolCall
  readonly reply: (answer: ToolCallAnswer) => void
}

/**
 * `AgentRuntime` over ACP 1 with `@agentclientprotocol/sdk`: the adapter is a child process
 * (Effect `ChildProcessSpawner`), ndjson over its stdin and stdout. Agent OS offers no client
 * capability but `session.tokenUsage`, so the agent works on files itself in `cwd`. Stderr is logged at debug level; its
 * last lines go into `AgentStartError`. Closing the scope cancels a running turn and stops the
 * process.
 */
export const makeAgentRuntimeAcp = (options: AgentRuntimeAcpOptions = {}) =>
  Layer.effect(
    AgentRuntime,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const timeout = options.timeout ?? Duration.seconds(30)
      const { commandSearchPath } = yield* AgentAdapters

      const connect = (
        launch: AcpLaunch,
        access: AgentAccess,
        env: Readonly<Record<string, string>> = {},
        answerToolCall: ToolCallAnswerer = (toolCall) =>
          Effect.succeed(answerFromAccessAlone(access, toolCall)),
      ): Effect.Effect<Connection, AgentStartError, Scope.Scope> =>
        Effect.gen(function* () {
          const startError = (reason: string) =>
            new AgentStartError({ command: launch.command, reason, ...installHint(launch.command) })
          const input = yield* Queue.unbounded<Uint8Array, Cause.Done>()
          const proc = yield* spawner
            .spawn(
              ChildProcess.make(launch.command, [...launch.args], {
                stdin: Stream.fromQueue(input),
                env: { PATH: commandSearchPath, ...env },
                extendEnv: true,
              }),
            )
            .pipe(
              Effect.mapError((e) =>
                startError(
                  e.reason._tag === "NotFound" ? `${launch.command} is not on the PATH` : e.message,
                ),
              ),
            )

          const stderr = yield* Ref.make<ReadonlyArray<string>>([])
          yield* proc.stderr.pipe(
            Stream.decodeText,
            Stream.splitLines,
            Stream.runForEach((line) =>
              Ref.update(stderr, (lines) => [...lines, line].slice(-STDERR_LINES)).pipe(
                Effect.andThen(
                  Effect.logDebug(line).pipe(Effect.annotateLogs("agent", launch.command)),
                ),
              ),
            ),
            Effect.ignore,
            Effect.forkScoped,
          )

          const turn = yield* Ref.make<Turn | undefined>(undefined)
          const usage: SessionUsage = {
            reported: NOTHING_REPORTED,
            endedTurns: 0,
            changes: yield* Queue.sliding<void>(1),
          }
          const tools: ToolCalls = new Map()

          const toolCallsToAnswer = yield* Queue.unbounded<ToolCallToAnswer>()
          yield* Stream.fromQueue(toolCallsToAnswer).pipe(
            Stream.mapEffect(
              ({ toolCall, reply }) =>
                Effect.exit(answerToolCall(toolCall)).pipe(
                  Effect.map((answered) =>
                    reply(Exit.isSuccess(answered) ? answered.value : { _tag: "Denied" }),
                  ),
                ),
              { concurrency: "unbounded" },
            ),
            Stream.runDrain,
            Effect.forkScoped,
          )

          const app = client()
            .onRequest(
              "session/request_permission",
              ({ params }) =>
                new Promise<RequestPermissionResponse>((resolve) => {
                  Queue.offerUnsafe(toolCallsToAnswer, {
                    toolCall: requestedToolCallOf(params),
                    reply: (answer) => resolve(toPermissionResponse(params, answer)),
                  })
                }),
            )
            .onNotification("session/update", ({ params }) => {
              const reported = withUsageOfUpdate(usage.reported, params.update)
              if (reported !== usage.reported) {
                usage.reported = reported
                Queue.offerUnsafe(usage.changes, undefined)
              }
              const update = toAgentUpdate(params.update, tools)
              // Sync, so the updates keep the order in which they came.
              const open = Ref.getUnsafe(turn)
              if (update === undefined || open === undefined) return
              if (update._tag === "Message") open.answer += update.text
              if (update._tag === "ToolCall") open.answer = ""
              Queue.offerUnsafe(open.queue, update)
            })

          const readable = Stream.toReadableStream(proc.stdout.pipe(Stream.orDie))
          const writable = new WritableStream<Uint8Array>({
            write: (chunk) => {
              Queue.offerUnsafe(input, chunk)
            },
            close: () => {
              Queue.endUnsafe(input)
            },
          })
          const acp = app.connect(ndJsonStream(writable, readable))
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              acp.close()
              Queue.endUnsafe(input)
            }),
          )

          const explain = (what: string, e: RequestError | typeof TIMED_OUT | typeof CLOSED) =>
            Effect.gen(function* () {
              if (e instanceof RequestError) return yield* Effect.fail(e)
              const lines = yield* Ref.get(stderr)
              const tail = lines.length === 0 ? "" : `\n${lines.join("\n")}`
              if (e === TIMED_OUT) return yield* startError(`no answer to ${what} in time${tail}`)
              return yield* startError(
                `the adapter closed the connection before it answered ${what}${tail}`,
              )
            })

          const request: Connection["request"] = (what, send, limit) => {
            const call = Effect.tryPromise({
              try: send,
              catch: (e) => (e instanceof RequestError ? e : CLOSED),
            })
            const limited =
              limit === undefined
                ? call
                : call.pipe(
                    Effect.timeoutOrElse({ duration: limit, orElse: () => Effect.fail(TIMED_OUT) }),
                  )
            return limited.pipe(Effect.catch((e) => explain(what, e)))
          }

          return { acp, request, turn, usage }
        })

      /** `initialize` with ACP 1; another version is a protocol error. */
      const initialize = (c: Connection, clientCapabilities: ClientCapabilities = {}) =>
        c
          .request(
            "initialize",
            () =>
              c.acp.agent.request("initialize", {
                protocolVersion: PROTOCOL_VERSION,
                clientCapabilities,
                clientInfo: { name: "agent-os", version: VERSION },
              }),
            timeout,
          )
          .pipe(
            Effect.catchIf(
              (e): e is RequestError => e instanceof RequestError,
              (e) =>
                Effect.fail(
                  new AgentProtocolError({ reason: `initialize: ${requestErrorInWords(e)}` }),
                ),
            ),
            Effect.filterOrFail(
              (r) => r.protocolVersion === PROTOCOL_VERSION,
              (r) =>
                new AgentProtocolError({
                  reason: `the adapter speaks ACP ${r.protocolVersion}; Agent OS speaks ACP ${PROTOCOL_VERSION}`,
                }),
            ),
          )

      const handshake = (launch: AgentLaunch) =>
        Effect.scoped(
          Effect.gen(function* () {
            const c = yield* connect(yield* acpLaunch(launch), "read-only")
            const r = yield* initialize(c)
            return {
              protocolVersion: r.protocolVersion,
              ...(r.agentInfo?.name === undefined ? {} : { adapterName: r.agentInfo.name }),
              ...(r.agentInfo?.version === undefined
                ? {}
                : { adapterVersion: r.agentInfo.version }),
            }
          }),
        )

      const signInState = (launch: AgentLaunch) =>
        Effect.scoped(
          Effect.gen(function* () {
            const c = yield* connect(yield* acpLaunch(launch), "read-only")
            const { agentCapabilities } = yield* initialize(c)
            if (!agentCapabilities?.auth?.status) return "CannotTell"
            const { state } = yield* c
              .request("auth/status", () => c.acp.agent.request("auth/status", {}), timeout)
              .pipe(
                Effect.catchIf(
                  (e): e is RequestError => e instanceof RequestError,
                  (e) =>
                    Effect.fail(
                      new AgentProtocolError({ reason: `auth/status: ${requestErrorInWords(e)}` }),
                    ),
                ),
              )
            if (state === "authenticated") return "SignedIn"
            return state === "unauthenticated" ? "SignedOut" : "CannotTell"
          }),
        )

      /** A `terminal` auth method: the agent's own command, with the method's arguments, signs in. */
      const runSignInCommand = (launch: AcpLaunch, method: AuthMethodTerminal) =>
        Effect.scoped(
          Effect.gen(function* () {
            const running = yield* spawner.spawn(
              ChildProcess.make(launch.command, [...launch.args, ...(method.args ?? [])], {
                stdin: "ignore",
                stdout: "ignore",
                env: { PATH: commandSearchPath, ...method.env },
                extendEnv: true,
              }),
            )
            const [errorOutput, exitCode] = yield* Effect.all(
              [Stream.mkString(Stream.decodeText(running.stderr)), running.exitCode],
              { concurrency: "unbounded" },
            )
            if (Number(exitCode) !== 0) {
              const lastLine = errorOutput.trim().split(/\r?\n/).at(-1)
              return yield* new AgentSignInFailed({
                command: launch.command,
                reason: lastLine || `the sign-in ended with code ${exitCode}`,
              })
            }
          }),
        ).pipe(
          Effect.mapError((e) =>
            e instanceof AgentSignInFailed
              ? e
              : new AgentSignInFailed({ command: launch.command, reason: e.message }),
          ),
        )

      /** An `agent` auth method: the running agent signs in, and answers when it is done. */
      const askAgentToSignIn = (c: Connection, launch: AcpLaunch, methodId: string) =>
        c
          .request(
            "authenticate",
            () => c.acp.agent.request("authenticate", { methodId }),
            undefined,
          )
          .pipe(
            Effect.catchIf(
              (e): e is RequestError => e instanceof RequestError,
              (e) =>
                Effect.fail(
                  new AgentSignInFailed({
                    command: launch.command,
                    reason: requestErrorInWords(e),
                  }),
                ),
            ),
          )

      const signIn: AgentRuntime["Service"]["signIn"] = ({ launch, acpMethodId }) =>
        Effect.gen(function* () {
          const acp = yield* acpLaunch(launch)
          yield* Effect.scoped(
            Effect.gen(function* () {
              const c = yield* connect(acp, "read-only")
              const { authMethods } = yield* initialize(c, { auth: { terminal: true } })
              const method = authMethods?.find(({ id }) => id === acpMethodId)
              if (method === undefined) {
                return yield* new AgentSignInFailed({
                  command: acp.command,
                  reason: "the agent offers no browser sign-in on this computer",
                })
              }
              if ("type" in method && method.type === "terminal") {
                return yield* runSignInCommand(acp, method)
              }
              yield* askAgentToSignIn(c, acp, acpMethodId)
            }),
          )
          if ((yield* signInState(launch)) === "SignedOut") {
            return yield* new AgentSignInFailed({
              command: acp.command,
              reason: "the sign-in ended without a login",
            })
          }
        })

      /** Records the usage while the session lives, and once more when its last turn is over. */
      const recordUsageUntilSessionCloses = (usage: SessionUsage, recordUsage: UsageRecorder) =>
        Effect.gen(function* () {
          const recordUsageSoFar = Effect.suspend(() => recordUsage(usageSoFar(usage.reported)))
          yield* Effect.addFinalizer(() =>
            usage.endedTurns > 0 || usage.reported !== NOTHING_REPORTED
              ? recordUsageSoFar
              : Effect.void,
          )
          yield* Stream.fromQueue(usage.changes).pipe(
            Stream.runForEach(() => recordUsageSoFar),
            Effect.forkScoped,
          )
        })

      const open: AgentRuntime["Service"]["open"] = (input) =>
        Effect.gen(function* () {
          const launch = yield* acpLaunch(input.launch)
          const { cwd, access } = input
          const c = yield* connect(launch, access, input.env, input.answerToolCall)
          yield* recordUsageUntilSessionCloses(c.usage, input.recordUsage)
          const init = yield* initialize(c, { session: { tokenUsage: {} } })
          const methods = (init.authMethods ?? []).map((m: AuthMethod) => m.id)
          const agentErrorOf = (what: string, e: RequestError) =>
            e.code === AUTH_REQUIRED
              ? new AgentAuthRequired({ command: launch.command, methods })
              : new AgentProtocolError({ reason: `${what}: ${requestErrorInWords(e)}` })
          const { sessionId } = yield* c
            .request(
              "session/new",
              () => c.acp.agent.request("session/new", { cwd, mcpServers: [] }),
              timeout,
            )
            .pipe(
              Effect.catchIf(
                (e): e is RequestError => e instanceof RequestError,
                (e) => Effect.fail(agentErrorOf("session/new", e)),
              ),
            )
          yield* Effect.logInfo(`Agent ${launch.command} started in ${cwd}`)
          yield* Effect.addFinalizer(() =>
            Effect.logInfo(`Agent ${launch.command} stopped in ${cwd}`),
          )
          // A turn still open when the scope closes is cancelled first.
          yield* Effect.addFinalizer(() =>
            Ref.get(c.turn).pipe(
              Effect.flatMap((q) =>
                q === undefined
                  ? Effect.void
                  : Effect.tryPromise(() =>
                      c.acp.agent.notify("session/cancel", { sessionId }),
                    ).pipe(Effect.ignore),
              ),
            ),
          )

          const prompt = (
            text: string,
            options: PromptOptions = {},
          ): Stream.Stream<AgentUpdate, AgentProtocolError | AgentAuthRequired> =>
            Stream.unwrap(
              Effect.gen(function* () {
                if ((yield* Ref.get(c.turn)) !== undefined)
                  return yield* new AgentProtocolError({ reason: "a turn is already running" })
                const queue = yield* Queue.unbounded<
                  AgentUpdate,
                  AgentProtocolError | AgentAuthRequired | Cause.Done
                >()
                const open: Turn = { queue, answer: "" }
                yield* Effect.acquireRelease(Ref.set(c.turn, open), () =>
                  Ref.set(c.turn, undefined),
                )
                const { outputSchema } = options
                const sent =
                  outputSchema === undefined ? text : withOutputSchema(text, outputSchema)
                const send = c
                  .request(
                    "session/prompt",
                    () =>
                      c.acp.agent.request("session/prompt", {
                        sessionId,
                        prompt: [{ type: "text", text: sent }],
                      }),
                    undefined,
                  )
                  .pipe(
                    Effect.mapError((e) =>
                      e instanceof RequestError
                        ? agentErrorOf("session/prompt", e)
                        : new AgentProtocolError({ reason: `session/prompt: ${e.reason}` }),
                    ),
                    Effect.matchEffect({
                      onSuccess: (r) => {
                        c.usage.endedTurns += 1
                        const result = turnResult(open.answer, outputSchema !== undefined)
                        return Queue.offer(queue, {
                          _tag: "TurnEnded",
                          stopReason: r.stopReason,
                          ...(result === undefined ? {} : { result }),
                        }).pipe(Effect.andThen(Queue.end(queue)))
                      },
                      onFailure: (e) => Queue.fail(queue, e),
                    }),
                  )
                const fiber = yield* Effect.forkScoped(send)
                // Interrupting the stream before the turn ends sends `session/cancel`.
                yield* Effect.addFinalizer((exit) =>
                  Exit.hasInterrupts(exit)
                    ? Effect.tryPromise(() =>
                        c.acp.agent.notify("session/cancel", { sessionId }),
                      ).pipe(Effect.ignore, Effect.andThen(Fiber.join(fiber)), Effect.asVoid)
                    : Effect.void,
                )
                return Stream.fromQueue(queue)
              }),
            )

          const session: AgentSession = { sessionId, prompt }
          return session
        })

      return { handshake, signInState, signIn, open }
    }),
  )

/** `AgentRuntime` over ACP with the default time limits. */
export const AgentRuntimeAcp = makeAgentRuntimeAcp()
