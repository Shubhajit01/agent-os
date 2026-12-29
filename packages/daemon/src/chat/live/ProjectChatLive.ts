import {
  type Agent,
  type AgentName,
  type AgentUpdate,
  type ModelSettingsOfRequirement,
  modelSettingsForRequirement,
  type ProjectChatMessage,
  type ProjectChatReplyState,
  ProjectChatText,
  type ProjectId,
  type StopReason,
  sessionModelRequestFor,
} from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import {
  Cause,
  DateTime,
  Duration,
  Effect,
  Exit,
  FiberMap,
  Layer,
  Option,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import {
  AgentProtocolError,
  AgentRuntime,
  type AgentSession,
  Agents,
  type ResumableSession,
} from "../../agent/index.ts"
import { Scheduler } from "../../execution/index.ts"
import { Permissions } from "../../permission/index.ts"
import { AppRuns, Projects } from "../../project/index.ts"
import { Spending } from "../../spending/index.ts"
import { DaemonEvents, ProjectStateStore } from "../../state/index.ts"
import { AgentStillWritesReply, NoMessageWithoutReply } from "../Errors.ts"
import { ProjectChat } from "../ProjectChat.ts"
import { type ProjectChatSession, ProjectChatStore } from "../ProjectChatStore.ts"
import { ProjectChatTools } from "../ProjectChatTools.ts"
import { newSessionPrompt, nextReplyPrompt, type PromptParts } from "./projectChatPrompt.ts"
import { projectFacts } from "./projectFacts.ts"

/** After this time the agent's cache is cold, and the old session costs more than a new one. */
export const SESSION_IS_WARM_FOR = Duration.hours(1)
export const MOST_TOKENS_IN_A_RESUMED_SESSION = 100_000

const WAITING_FOR_MESSAGE: ProjectChatReplyState = { _tag: "WaitingForUserMessage" }

/** A message of the user that has no reply, and no reply runs: why. */
const replyDidNotFinish = (errorCode: string, message: string): ProjectChatReplyState => ({
  _tag: "ReplyDidNotFinish",
  errorCode,
  message,
})

const STOPPED_BY_USER = replyDidNotFinish("StoppedByUser", "You stopped the reply")
const DAEMON_STOPPED = replyDidNotFinish("DaemonStopped", "Agent OS stopped before the reply ended")

const isTaggedError = (error: unknown): error is TaggedFailure =>
  typeof error === "object" && error !== null && "_tag" in error

const stateOfFailure = (error: unknown): ProjectChatReplyState => {
  if (!isTaggedError(error)) return replyDidNotFinish("ReplyFailed", "The reply failed")
  const { resetsAt } = error as { resetsAt?: DateTime.Utc }
  return {
    _tag: "ReplyDidNotFinish",
    errorCode: error._tag,
    message: describeError(error, "named"),
    ...(resetsAt === undefined ? {} : { tryAgainAfter: resetsAt }),
  }
}

const isStillGoodToResume = (
  saved: ProjectChatSession,
  agent: AgentName,
  now: DateTime.Utc,
): boolean =>
  saved.agent === agent &&
  Duration.isLessThanOrEqualTo(DateTime.distance(saved.savedAt, now), SESSION_IS_WARM_FOR) &&
  (saved.tokensInContext ?? 0) <= MOST_TOKENS_IN_A_RESUMED_SESSION

type SessionToResume = {
  readonly session: ResumableSession
  readonly since: ReadonlyArray<ProjectChatMessage>
}

/** What the agent's turn gave until now. */
interface TurnSoFar {
  readonly textSoFar: string
  readonly answer?: string | undefined
  readonly stopReason?: StopReason
}

const turnAfterUpdate = (turn: TurnSoFar, update: AgentUpdate): TurnSoFar => {
  if (update._tag === "Message") return { ...turn, textSoFar: turn.textSoFar + update.text }
  // What the agent said before a tool call is not part of its final answer.
  if (update._tag === "ToolCall") return { ...turn, textSoFar: "" }
  if (update._tag === "TurnEnded") {
    return { ...turn, answer: update.result, stopReason: update.stopReason }
  }
  return turn
}

const finalAnswerOf = ({ answer, stopReason }: TurnSoFar) =>
  stopReason !== "end_turn" || answer === undefined || answer.trim() === ""
    ? Effect.fail(
        new AgentProtocolError({
          reason: `the agent gave no answer (${stopReason ?? "the turn did not end"})`,
        }),
      )
    : Effect.succeed(ProjectChatText.make(answer))

interface ReplyInput {
  readonly project: ProjectId
  readonly userMessage: ProjectChatMessage
  readonly text: ProjectChatText
  readonly agent: Agent
  readonly modelSettings: ModelSettingsOfRequirement
}

/**
 * `ProjectChat`: stores the messages and runs one reply at a time for each project, in a fiber of
 * this Layer, so a reply goes on when the user leaves the page. Each reply starts the agent
 * `read-only` with the tools of Agent OS and stops it at the end. Needs `Projects`, `Agents`,
 * `AgentRuntime`, `Spending`, `ProjectStateStore`, `Scheduler`, `Permissions`, `AppRuns`,
 * `ProjectChatStore`, `ProjectChatTools` and `DaemonEvents`.
 */
export const ProjectChatLive = Layer.effect(
  ProjectChat,
  Effect.gen(function* () {
    const projects = yield* Projects
    const agents = yield* Agents
    const runtime = yield* AgentRuntime
    const spending = yield* Spending
    const state = yield* ProjectStateStore
    const scheduler = yield* Scheduler
    const permissions = yield* Permissions
    const appRuns = yield* AppRuns
    const store = yield* ProjectChatStore
    const tools = yield* ProjectChatTools
    const events = yield* DaemonEvents

    const replyFibers = yield* FiberMap.make<ProjectId>()
    const oneStartAtATime = yield* Semaphore.make(1)
    const replyStates = new Map<ProjectId, SubscriptionRef.SubscriptionRef<ProjectChatReplyState>>()
    const modelSettingsOfChats = new Map<ProjectId, ModelSettingsOfRequirement>()

    const stateOfStoredChat = (project: ProjectId) =>
      Effect.map(store.messagesSinceUnansweredMessage(project), (unanswered) =>
        Option.isNone(unanswered) ? WAITING_FOR_MESSAGE : DAEMON_STOPPED,
      )

    const replyStateOf = (project: ProjectId) =>
      Effect.gen(function* () {
        const known = replyStates.get(project)
        if (known !== undefined) return known
        const made = yield* SubscriptionRef.make(yield* stateOfStoredChat(project))
        const madeMeanwhile = replyStates.get(project)
        if (madeMeanwhile !== undefined) return madeMeanwhile
        replyStates.set(project, made)
        return made
      })

    const showReplyState = (project: ProjectId, replyState: ProjectChatReplyState) =>
      Effect.flatMap(replyStateOf(project), (ref) => SubscriptionRef.set(ref, replyState))

    const chatChanged = (project: ProjectId) =>
      events.publish({ _tag: "ProjectChatChanged", project })

    const situationOf = (project: ProjectId) =>
      Effect.gen(function* () {
        const requirements = yield* state.requirements(project)
        const facts = projectFacts({
          requirements,
          tasks: yield* state.tasks(project),
          scheduler: yield* scheduler.status(project),
          permissions: yield* permissions.overview(project),
          appRun: yield* appRuns.statusOf(project),
        })
        return { requirements, facts }
      })

    /** The last session, when it is good to resume, and what happened since its last reply. */
    const takeSessionToResume = (project: ProjectId, agent: AgentName) =>
      Effect.gen(function* () {
        const saved = yield* store.takeSession(project)
        const now = yield* DateTime.now
        if (Option.isNone(saved) || !isStillGoodToResume(saved.value, agent, now)) return undefined
        const since = yield* store.messagesAfter(project, saved.value.knowsUpTo)
        return { session: saved.value.session, since }
      })

    const saveReply = (
      input: ReplyInput,
      text: ProjectChatText,
      session: Omit<ProjectChatSession, "agent" | "savedAt" | "knowsUpTo"> | undefined,
    ) =>
      state.transaction(
        Effect.gen(function* () {
          const reply = yield* store.append(input.project, { _tag: "AgentReply", text })
          if (session === undefined) return
          yield* store.saveSession(input.project, {
            ...session,
            agent: input.agent.name,
            savedAt: reply.at,
            knowsUpTo: reply.id,
          })
        }),
      )

    const openSessionForReply = (input: ReplyInput, path: string, resume?: ResumableSession) =>
      Effect.gen(function* () {
        const { project, agent, text, modelSettings } = input
        // Destructured: the fs-write lint rule matches any `x.open(` call.
        const { open: openSession } = runtime
        return yield* openSession({
          launch: agent.launch,
          cwd: path,
          access: "read-only",
          recordUsage: yield* spending.recorderForNewRun({
            project,
            agent: agent.name,
            work: { _tag: "ProjectChat" },
          }),
          model: sessionModelRequestFor(
            modelSettingsForRequirement(agent.modelSettings, modelSettings),
            { _tag: "ProjectChat" },
          ),
          tools: tools.toolsForReply({ project, userMessage: text }),
          ...(resume === undefined ? {} : { resume }),
        })
      })

    const determinePrompt = (
      project: ProjectId,
      projectName: string,
      session: AgentSession,
      lastSession: SessionToResume | undefined,
    ) =>
      Effect.gen(function* () {
        const { requirements, facts } = yield* situationOf(project)
        const parts: PromptParts = {
          projectName,
          facts,
          requirements,
          canCallTools: session.toolSupport !== "CannotCallTools",
        }
        return lastSession !== undefined && session.conversation === "Resumed"
          ? nextReplyPrompt(parts, lastSession.since)
          : newSessionPrompt(parts, (yield* store.page(project)).messages)
      })

    /** Shows the answer while the agent writes it, and gives it when the turn ends. */
    const collectFinalAnswer = (project: ProjectId, session: AgentSession, prompt: string) =>
      Effect.gen(function* () {
        const showTextSoFar = (textSoFar: string) =>
          showReplyState(project, { _tag: "AgentWritingReply", textSoFar })
        yield* showTextSoFar("")
        const turn = yield* session.prompt(prompt).pipe(
          Stream.runFoldEffect(
            (): TurnSoFar => ({ textSoFar: "" }),
            (soFar, update) => {
              const next = turnAfterUpdate(soFar, update)
              return next.textSoFar === soFar.textSoFar
                ? Effect.succeed(next)
                : Effect.as(showTextSoFar(next.textSoFar), next)
            },
          ),
        )
        return yield* finalAnswerOf(turn)
      })

    const sessionToStore = (session: AgentSession) =>
      Effect.gen(function* () {
        const resumableSession = yield* session.resumableSession ?? Effect.undefined
        if (resumableSession === undefined) return undefined
        const tokensInContext = yield* session.tokensInContext ?? Effect.undefined
        return {
          session: resumableSession,
          ...(tokensInContext === undefined ? {} : { tokensInContext }),
        }
      })

    /** One reply: the agent starts, gets the prompt, and its final answer is stored. */
    const writeReply = (input: ReplyInput) =>
      Effect.gen(function* () {
        const { project, agent } = input
        const { name, path } = yield* projects.get(project)
        const lastSession = yield* takeSessionToResume(project, agent.name)
        const session = yield* openSessionForReply(input, path, lastSession?.session)
        const prompt = yield* determinePrompt(project, name, session, lastSession)
        const answer = yield* collectFinalAnswer(project, session, prompt)
        yield* saveReply(input, answer, yield* sessionToStore(session))
        // Here and not after the agent stopped: a stop in between must not hide a stored reply.
        yield* chatChanged(project)
      }).pipe(Effect.scoped)

    /** The reply and what the user sees at its end: done, or why it did not finish. */
    const replyAndShowItsEnd = (input: ReplyInput) =>
      writeReply(input).pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const { project } = input
            if (Exit.isSuccess(exit)) {
              return yield* showReplyState(project, WAITING_FOR_MESSAGE)
            }
            if (Cause.hasInterruptsOnly(exit.cause)) return
            yield* Effect.logWarning("The reply of a project chat failed", exit.cause)
            yield* showReplyState(project, stateOfFailure(Cause.squash(exit.cause)))
          }).pipe(Effect.ignore),
        ),
        Effect.ignore,
      )

    const startReply = (input: ReplyInput) =>
      Effect.gen(function* () {
        yield* showReplyState(input.project, { _tag: "AgentWritingReply", textSoFar: "" })
        yield* FiberMap.run(replyFibers, input.project, replyAndShowItsEnd(input))
      })

    const failWhenReplyRuns = (project: ProjectId) =>
      Effect.gen(function* () {
        if (yield* FiberMap.has(replyFibers, project)) {
          return yield* new AgentStillWritesReply({ project })
        }
      })

    return ProjectChat.of({
      send: (project, text, modelSettings = {}) =>
        oneStartAtATime.withPermit(
          Effect.gen(function* () {
            yield* projects.get(project)
            // Before the message is stored: with no agent, nothing is.
            const agent = yield* agents.default
            yield* failWhenReplyRuns(project)
            const userMessage = yield* store.append(project, { _tag: "UserMessage", text })
            modelSettingsOfChats.set(project, modelSettings)
            yield* chatChanged(project)
            yield* startReply({ project, userMessage, text, agent, modelSettings })
            return userMessage
          }),
        ),

      tryReplyAgain: (project) =>
        oneStartAtATime.withPermit(
          Effect.gen(function* () {
            yield* projects.get(project)
            const agent = yield* agents.default
            yield* failWhenReplyRuns(project)
            const unanswered = yield* store.messagesSinceUnansweredMessage(project)
            const userMessage = Option.getOrUndefined(unanswered)?.[0]
            if (userMessage?.content._tag !== "UserMessage") {
              return yield* new NoMessageWithoutReply({ project })
            }
            yield* startReply({
              project,
              userMessage,
              text: userMessage.content.text,
              agent,
              modelSettings: modelSettingsOfChats.get(project) ?? {},
            })
          }),
        ),

      stopReply: (project) =>
        Effect.gen(function* () {
          if (!(yield* FiberMap.has(replyFibers, project))) return
          yield* FiberMap.remove(replyFibers, project)
          const stored = yield* Effect.orElseSucceed(
            stateOfStoredChat(project),
            () => DAEMON_STOPPED,
          )
          yield* Effect.ignore(
            showReplyState(
              project,
              stored._tag === "WaitingForUserMessage" ? stored : STOPPED_BY_USER,
            ),
          )
        }),

      messages: (project, before) =>
        Effect.andThen(projects.get(project), store.page(project, before)),

      watchReply: (project) =>
        Stream.unwrap(
          Effect.gen(function* () {
            yield* projects.get(project)
            return SubscriptionRef.changes(yield* replyStateOf(project))
          }),
        ),
    })
  }),
)
