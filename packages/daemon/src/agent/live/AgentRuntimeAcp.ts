import {
  AGENT_PRESETS,
  type AgentAccess,
  type AgentLaunch,
  type AgentOfferedValue,
  type AgentUpdate,
  chooseEffortWithinLimit,
  findModelForTier,
  launchName,
  type ModelInUse,
  type ModelTier,
  type ModelTierTargets,
  type ReadOnlySessionOfAgent,
  type RequestedToolCall,
  type SessionMetaOfAgent,
  type SessionModelRequest,
} from "@agent-os/domain"
import {
  type AuthMethod,
  type AuthMethodTerminal,
  type ClientCapabilities,
  type ClientConnection,
  client,
  McpOverAcpProvider,
  methods,
  type McpServer,
  type NewSessionRequest,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type RequestPermissionResponse,
  type SessionConfigOption,
} from "@agentclientprotocol/sdk/unstable"
import {
  type Cause,
  DateTime,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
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
  type ResumableSession,
  type ToolCallAnswer,
  type ToolCallAnswerer,
  type UsageRecorder,
} from "../AgentRuntime.ts"
import type { AgentTool, AgentToolAnswer } from "../AgentTool.ts"
import {
  AgentAuthRequired,
  AgentProtocolError,
  AgentSignInFailed,
  AgentStartError,
  AgentUsageLimitReached,
} from "../Errors.ts"
import { type AcpModelOptions, acpModelOptionsOf, acpModeOptionOf } from "./AcpModelOptions.ts"
import { AGENT_OS_MCP_SERVER, type AcpToolServer, makeAcpToolServer } from "./AcpToolServer.ts"
import { planLimitsOfQuotaPools } from "./AcpPlanLimits.ts"
import {
  answerFromAccessAlone,
  requestedToolCallOf,
  type ToolCalls,
  toAgentUpdate,
  toPermissionResponse,
  turnResult,
  withOutputSchema,
} from "./AcpUpdates.ts"
import {
  hasReportedUsage,
  modelThatUsedMostTokens,
  NOTHING_REPORTED,
  nothingReportedSinceResume,
  type ReportedUsage,
  runningTotalOfSession,
  usageSoFar,
  withUsageOfUpdate,
} from "./AcpUsage.ts"

export interface AgentRuntimeAcpOptions {
  /** Time limit for `initialize`, `session/new` and `session/resume`. Default 30 s (a first `npx` run is slow). */
  readonly timeout?: Duration.Input
  /**
   * What each model tier means for an agent. Default: `modelTiers` of the preset with the same
   * command (`AGENT_PRESETS`); an agent with none keeps its own model in a tier.
   */
  readonly modelTiersOf?: (launch: { readonly command: string }) => ModelTierTargets | undefined
  /**
   * What stops an agent from changing anything in a `read-only` session. Default:
   * `readOnlySession` of the preset with the same command; an agent with none keeps its own mode.
   */
  readonly readOnlySessionOf?: (launch: {
    readonly command: string
  }) => ReadOnlySessionOfAgent | undefined
  /** Default: `sessionMeta` of the preset with the same command. */
  readonly sessionMetaOf?: (launch: { readonly command: string }) => SessionMetaOfAgent | undefined
}

const presetOf = (launch: { readonly command: string }) =>
  Object.values(AGENT_PRESETS).find(
    (preset) => preset.launch._tag === "Acp" && preset.launch.command === launch.command,
  )

const modelTiersOfPreset = (launch: { readonly command: string }) => presetOf(launch)?.modelTiers

const readOnlySessionOfPreset = (launch: { readonly command: string }) =>
  presetOf(launch)?.readOnlySession

const sessionMetaOfPreset = (launch: { readonly command: string }) => presetOf(launch)?.sessionMeta

/** The model and effort that a session request wants, before the effort limit. */
interface WantedModelAndEffort {
  /** Absent: keep the agent's model. */
  readonly model?: AgentOfferedValue
  /** Absent: keep the agent's effort (the limit still applies). */
  readonly effort?: string
  readonly tier?: ModelTier
  /** Set when the request named a model that the agent does not offer. */
  readonly modelNotOffered?: string
}

const wantedModelAndEffort = (
  request: SessionModelRequest,
  models: ReadonlyArray<AgentOfferedValue>,
  tiers: ModelTierTargets | undefined,
): WantedModelAndEffort => {
  switch (request.model._tag) {
    case "AgentsOwnChoice":
      return {}
    case "OneModel": {
      const name = request.model.model
      const model = models.find((offered) => offered.value === name)
      return model === undefined ? { modelNotOffered: name } : { model }
    }
    case "Tier": {
      const tier = request.model.tier
      const target = tiers?.[tier]
      if (target === undefined) return { tier }
      const model = findModelForTier(models, target)
      const notFound = target.modelNameHas !== undefined && model === undefined
      return {
        tier,
        effort: target.effort,
        ...(model === undefined ? {} : { model }),
        ...(notFound ? { modelNotOffered: target.modelNameHas } : {}),
      }
    }
  }
}

/** For the daemon log: " with model sonnet, effort medium (everyday)", or nothing. */
const modelInUseInWords = (modelInUse: ModelInUse): string => {
  const parts = [
    ...(modelInUse.model === undefined ? [] : [`model ${modelInUse.model}`]),
    ...(modelInUse.effort === undefined ? [] : [`effort ${modelInUse.effort}`]),
  ]
  if (parts.length === 0) return ""
  const tier = modelInUse.tier === undefined ? "" : ` (${modelInUse.tier})`
  return ` with ${parts.join(", ")}${tier}`
}

const AGENTS_OWN_MODEL_WITH_NO_LIMIT: SessionModelRequest = {
  model: { _tag: "AgentsOwnChoice" },
  effortLimit: { _tag: "NoLimit" },
}

/** The tier shows only when the agent has a model option: else the agent ran its own model. */
const modelInUseOf = (options: AcpModelOptions, tier: ModelTier | undefined): ModelInUse => ({
  ...(options.offer.currentModel === undefined ? {} : { model: options.offer.currentModel }),
  ...(options.offer.currentEffort === undefined ? {} : { effort: options.offer.currentEffort }),
  ...(tier === undefined || options.modelOptionId === undefined ? {} : { tier }),
})

/** Lines of the adapter's stderr kept for `AgentStartError.reason`. */
const STDERR_LINES = 20

/** Marks a request that got no answer within its time limit. */
const TIMED_OUT = Symbol("timed out")

/** Marks a request that failed without a JSON-RPC error answer: the connection closed. */
const CLOSED = Symbol("closed")

/** The JSON-RPC code of ACP `auth_required`. */
const AUTH_REQUIRED = RequestError.authRequired().code

/** The JSON-RPC code of ACP `Quota exceeded`. */
const QUOTA_EXCEEDED = -32003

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

const usageLimitReachedOf = (error: RequestError): AgentUsageLimitReached => {
  const { data } = error
  const resetsAt =
    typeof data === "object" &&
    data !== null &&
    "resetsAt" in data &&
    typeof data.resetsAt === "string"
      ? DateTime.make(data.resetsAt)
      : Option.none()
  return new AgentUsageLimitReached({
    reason: requestErrorInWords(error),
    ...(Option.isSome(resetsAt) ? { resetsAt: DateTime.toUtc(resetsAt.value) } : {}),
  })
}

/** The npm package to install, when the command is the adapter of a known agent. */
export const installHint = (command: string) => {
  const preset = presetOf({ command })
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
  /**
   * Gives the agent the tools of Agent OS: the entry for `mcpServers` of the session's start. Call
   * it after `initialize`, only for an agent with `mcpCapabilities.acp`.
   */
  readonly serveTools: (tools: ReadonlyArray<AgentTool>) => Effect.Effect<McpServer>
}

/** What the agent used in the session. Its updates count outside a turn too. */
interface SessionUsage {
  reported: ReportedUsage
  endedTurns: number
  /** What `open` chose. Empty until the session has its model. */
  chosenModel: ModelInUse
  /** Has an item when `reported` changed and is not recorded yet. */
  readonly changes: Queue.Queue<void>
}

/** The agent's real model name wins: the chosen one can be an alias such as `default`. */
const modelThatRan = ({ reported, chosenModel }: SessionUsage): ModelInUse => {
  const model = modelThatUsedMostTokens(reported)
  return model === undefined ? chosenModel : { ...chosenModel, model }
}

interface Turn {
  readonly queue: Queue.Queue<
    AgentUpdate,
    AgentProtocolError | AgentAuthRequired | AgentUsageLimitReached | Cause.Done
  >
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

/** A call that the agent makes to one of our tools: the answer goes back through `reply`. */
interface ToolRun {
  readonly tool: AgentTool
  readonly input: unknown
  readonly reply: (answer: AgentToolAnswer) => void
}

const TOOL_FAILED: AgentToolAnswer = { _tag: "ToolRefused", reason: "Agent OS could not do this" }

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
      const modelTiersOf = options.modelTiersOf ?? modelTiersOfPreset
      const readOnlySessionOf = options.readOnlySessionOf ?? readOnlySessionOfPreset
      const sessionMetaOf = options.sessionMetaOf ?? sessionMetaOfPreset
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
            chosenModel: {},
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

          const toolRuns = yield* Queue.unbounded<ToolRun>()
          yield* Stream.fromQueue(toolRuns).pipe(
            Stream.mapEffect(
              ({ tool, input, reply }) =>
                tool.run(input).pipe(
                  Effect.catchCause((cause) =>
                    Effect.logWarning(`The tool ${tool.name} failed`, cause).pipe(
                      Effect.as(TOOL_FAILED),
                    ),
                  ),
                  Effect.map(reply),
                ),
              { concurrency: "unbounded" },
            ),
            Stream.runDrain,
            Effect.forkScoped,
          )
          const runTool = (tool: AgentTool, input: unknown) =>
            new Promise<AgentToolAnswer>((reply) => {
              Queue.offerUnsafe(toolRuns, { tool, input, reply })
            })

          const mcp = new McpOverAcpProvider()
          let toolServer: AcpToolServer | undefined

          const app = client()
            .onRequest(methods.client.mcp.message, mcp.handleRequest)
            .onRequest(
              "session/request_permission",
              ({ params }) =>
                new Promise<RequestPermissionResponse>((resolve) => {
                  // A tool of Agent OS decides itself what it refuses.
                  if (toolServer?.isCallOfOwnTool(params)) {
                    resolve(toPermissionResponse(params, { _tag: "Allowed" }))
                    return
                  }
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
              toolServer?.rememberToolCall(params.update)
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

          const serveTools = (served: ReadonlyArray<AgentTool>) =>
            Effect.sync(() => {
              toolServer = makeAcpToolServer(served, runTool)
              return mcp.registerServer(acp.agent, {
                name: AGENT_OS_MCP_SERVER,
                handler: toolServer.handler,
              }).declaration
            })

          return { acp, request, turn, usage, serveTools }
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
          const recordUsageSoFar = Effect.suspend(() =>
            recordUsage(usageSoFar(usage.reported), modelThatRan(usage)),
          )
          yield* Effect.addFinalizer(() =>
            usage.endedTurns > 0 || hasReportedUsage(usage.reported)
              ? recordUsageSoFar
              : Effect.void,
          )
          yield* Stream.fromQueue(usage.changes).pipe(
            Stream.runForEach(() => recordUsageSoFar),
            Effect.forkScoped,
          )
        })

      interface OpenedSession {
        readonly c: Connection
        readonly sessionId: string
        readonly command: string
        readonly configOptions: ReadonlyArray<SessionConfigOption> | null | undefined
        readonly agentErrorOf: (
          what: string,
          e: RequestError,
        ) => AgentProtocolError | AgentAuthRequired | AgentUsageLimitReached
      }

      const setConfigOption = (
        { c, sessionId, agentErrorOf }: OpenedSession,
        configId: string,
        value: string,
      ) =>
        c
          .request(
            "session/set_config_option",
            () => c.acp.agent.request("session/set_config_option", { sessionId, configId, value }),
            timeout,
          )
          .pipe(
            Effect.map(({ configOptions }) => configOptions),
            Effect.catchIf(
              (e): e is RequestError => e instanceof RequestError,
              (e) => Effect.fail(agentErrorOf("session/set_config_option", e)),
            ),
          )

      /**
       * Puts the session in the mode in which the agent asks before each change, so that
       * `decideToolCall` can deny it. An agent that cannot do this does not start. It is set also
       * when the agent already names this mode: Codex can name it and still have another reviewer.
       * Returns the config options after the change.
       */
      const setModeThatAsks = (opened: OpenedSession, modeThatAsks: string) =>
        Effect.gen(function* () {
          const option = acpModeOptionOf(opened.configOptions)
          if (option === undefined || !option.offeredModes.includes(modeThatAsks)) {
            return yield* new AgentProtocolError({
              reason: `${opened.command} has no mode "${modeThatAsks}", in which it asks before it changes files. Update it.`,
            })
          }
          const configOptions = yield* setConfigOption(opened, option.optionId, modeThatAsks)
          const modeNow = acpModeOptionOf(configOptions)?.currentMode
          if (modeNow !== modeThatAsks) {
            return yield* new AgentProtocolError({
              reason: `${opened.command} did not change to the mode "${modeThatAsks}", in which it asks before it changes files.`,
            })
          }
          return configOptions
        })

      /**
       * Sets the model and the effort of a session that starts or resumes (docs/plans/model-routing.md): first the
       * model, because the efforts depend on it; then the effort, never above the limit. A model
       * that the agent refuses or does not offer leaves its own, with a log line. An effort that it
       * refuses fails the session: the limit is about price.
       */
      const applyModelRequest = (opened: OpenedSession, request: SessionModelRequest) =>
        Effect.gen(function* () {
          const { command } = opened
          const setOption = (configId: string, value: string) =>
            setConfigOption(opened, configId, value).pipe(Effect.map(acpModelOptionsOf))

          const setWantedModel = (options: AcpModelOptions, wanted: WantedModelAndEffort) =>
            Effect.gen(function* () {
              if (wanted.modelNotOffered !== undefined)
                yield* Effect.logWarning(
                  `Agent ${command} offers no model "${wanted.modelNotOffered}": it keeps its own`,
                )
              const model = wanted.model
              const modelOptionId = options.modelOptionId
              if (model === undefined || modelOptionId === undefined) return options
              if (model.value === options.offer.currentModel) return options
              return yield* setOption(modelOptionId, model.value).pipe(
                Effect.catchTag("AgentProtocolError", (refused) =>
                  Effect.logWarning(
                    `Agent ${command} refused model "${model.value}": ${refused.reason}`,
                  ).pipe(Effect.as(options)),
                ),
              )
            })

          const setEffortWithinLimit = (options: AcpModelOptions, wanted: WantedModelAndEffort) =>
            Effect.gen(function* () {
              const effortOptionId = options.effortOptionId
              if (effortOptionId === undefined) return options
              const effort = chooseEffortWithinLimit({
                efforts: options.offer.efforts,
                currentEffort: options.offer.currentEffort,
                wanted: wanted.effort,
                limit: request.effortLimit,
              })
              if (effort === undefined) return options
              return yield* setOption(effortOptionId, effort)
            })

          const offered = acpModelOptionsOf(opened.configOptions)
          const wanted = wantedModelAndEffort(
            request,
            offered.offer.models,
            modelTiersOf({ command }),
          )
          const withModel = yield* setWantedModel(offered, wanted)
          const withEffort = yield* setEffortWithinLimit(withModel, wanted)
          return { modelOffer: withEffort.offer, modelInUse: modelInUseOf(withEffort, wanted.tier) }
        })

      const open: AgentRuntime["Service"]["open"] = (input) =>
        Effect.gen(function* () {
          const launch = yield* acpLaunch(input.launch)
          const { cwd, access } = input
          const c = yield* connect(launch, access, input.env, input.answerToolCall)
          yield* recordUsageUntilSessionCloses(c.usage, input.recordUsage)
          const init = yield* initialize(c, { session: { tokenUsage: {} } })
          const authMethodIds = (init.authMethods ?? []).map((m: AuthMethod) => m.id)
          const agentErrorOf = (what: string, e: RequestError) => {
            if (e.code === AUTH_REQUIRED) {
              return new AgentAuthRequired({ command: launch.command, methods: authMethodIds })
            }
            if (e.code === QUOTA_EXCEEDED) return usageLimitReachedOf(e)
            return new AgentProtocolError({ reason: `${what}: ${requestErrorInWords(e)}` })
          }
          const readOnlySession = access === "read-only" ? readOnlySessionOf(launch) : undefined
          const sessionMeta = sessionMetaOf(launch)?.[access]
          const tools = input.tools ?? []
          const canCallTools = init.agentCapabilities?.mcpCapabilities?.acp === true
          const mcpServers =
            tools.length > 0 && canCallTools ? [yield* c.serveTools(tools)] : []
          const sessionStart: NewSessionRequest = {
            cwd,
            mcpServers,
            ...(sessionMeta === undefined ? {} : { _meta: { ...sessionMeta } }),
          }
          const canResume = init.agentCapabilities?.sessionCapabilities?.resume != null

          const startNewSession = c
            .request("session/new", () => c.acp.agent.request("session/new", sessionStart), timeout)
            .pipe(
              Effect.map(({ sessionId, configOptions }) => ({
                conversation: "New" as const,
                sessionId,
                configOptions,
              })),
              Effect.catchIf(
                (e): e is RequestError => e instanceof RequestError,
                (e) => Effect.fail(agentErrorOf("session/new", e)),
              ),
            )

          const resumeSession = ({ sessionId, runningTotal }: ResumableSession) =>
            Effect.gen(function* () {
              c.usage.reported = nothingReportedSinceResume(runningTotal)
              const { configOptions } = yield* c.request(
                "session/resume",
                () => c.acp.agent.request("session/resume", { sessionId, ...sessionStart }),
                timeout,
              )
              return { conversation: "Resumed" as const, sessionId, configOptions }
            }).pipe(
              Effect.catchIf(
                (e): e is RequestError => e instanceof RequestError,
                (e) => Effect.fail(agentErrorOf("session/resume", e)),
              ),
              Effect.catchTag("AgentProtocolError", ({ reason }) =>
                Effect.gen(function* () {
                  yield* Effect.logInfo(
                    `Agent ${launch.command} starts a new session, because it cannot continue the last one: ${reason}`,
                  )
                  c.usage.reported = NOTHING_REPORTED
                  return yield* startNewSession
                }),
              ),
            )

          const { conversation, sessionId, configOptions } = yield* input.resume !== undefined &&
          canResume
            ? resumeSession(input.resume)
            : startNewSession
          const opened = { c, sessionId, command: launch.command, configOptions, agentErrorOf }
          const optionsInMode =
            readOnlySession === undefined
              ? configOptions
              : yield* setModeThatAsks(opened, readOnlySession.modeThatAsks)
          const { modelOffer, modelInUse } = yield* applyModelRequest(
            { ...opened, configOptions: optionsInMode },
            input.model ?? AGENTS_OWN_MODEL_WITH_NO_LIMIT,
          )
          c.usage.chosenModel = modelInUse
          yield* Effect.logInfo(
            `Agent ${launch.command} started in ${cwd}${modelInUseInWords(modelInUse)}`,
          )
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
          ): Stream.Stream<
            AgentUpdate,
            AgentProtocolError | AgentAuthRequired | AgentUsageLimitReached
          > =>
            Stream.unwrap(
              Effect.gen(function* () {
                if ((yield* Ref.get(c.turn)) !== undefined)
                  return yield* new AgentProtocolError({ reason: "a turn is already running" })
                const queue = yield* Queue.unbounded<
                  AgentUpdate,
                  AgentProtocolError | AgentAuthRequired | AgentUsageLimitReached | Cause.Done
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

          const planLimits = c
            .request("quota/status", () => c.acp.agent.request("quota/status", {}), timeout)
            .pipe(
              Effect.map(({ pools }) => planLimitsOfQuotaPools(pools)),
              Effect.catchIf(
                (e): e is RequestError => e instanceof RequestError,
                (e) => Effect.fail(agentErrorOf("quota/status", e)),
              ),
            )

          const session: AgentSession = {
            sessionId,
            conversation,
            prompt,
            modelOffer,
            modelInUse,
            ...(tools.length === 0
              ? {}
              : { toolSupport: canCallTools ? "CanCallTools" : "CannotCallTools" }),
            ...(canResume
              ? {
                  resumableSession: Effect.sync(() => ({
                    sessionId,
                    runningTotal: runningTotalOfSession(c.usage.reported),
                  })),
                }
              : {}),
            ...(init.agentCapabilities?.quota ? { planLimits } : {}),
          }
          return session
        })

      return { handshake, signInState, signIn, open }
    }),
  )

/** `AgentRuntime` over ACP with the default time limits. */
export const AgentRuntimeAcp = makeAgentRuntimeAcp()
