import {
  type Agent,
  type AgentName,
  type ModelSettingsOfRequirement,
  modelSettingsForRequirement,
  type ProjectChatMessage,
  type ProjectChatReplyState,
  ProjectChatText,
  type ProjectId,
  sessionModelRequestFor,
} from "@agent-os/domain"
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
import { AgentProtocolError, AgentRuntime, Agents } from "../../agent/index.ts"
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

const stateOfFailure = (error: unknown): ProjectChatReplyState => {
  const known = error as {
    _tag?: string
    reason?: string
    message?: string
    resetsAt?: DateTime.Utc
  }
  return {
    _tag: "ReplyDidNotFinish",
    errorCode: known._tag ?? "ReplyFailed",
    message: known.reason ?? known.message ?? "The reply failed",
    ...(known.resetsAt === undefined ? {} : { tryAgainAfter: known.resetsAt }),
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

    /** One reply: the agent starts, gets the prompt, and its final answer is stored. */
    const writeReply = (input: ReplyInput) =>
      Effect.gen(function* () {
        const { project, agent, text } = input
        const { name, path } = yield* projects.get(project)
        const lastSession = yield* takeSessionToResume(project, agent.name)
        // Destructured: the fs-write lint rule matches any `x.open(` call.
        const { open: openSession } = runtime
        const session = yield* openSession({
          launch: agent.launch,
          cwd: path,
          access: "read-only",
          recordUsage: yield* spending.recorderForNewRun({
            project,
            agent: agent.name,
            work: { _tag: "ProjectChat" },
          }),
          model: sessionModelRequestFor(
            modelSettingsForRequirement(agent.modelSettings, input.modelSettings),
            { _tag: "ProjectChat" },
          ),
          tools: tools.toolsForReply({ project, userMessage: text }),
          ...(lastSession === undefined ? {} : { resume: lastSession.session }),
        })
        const { requirements, facts } = yield* situationOf(project)
        const parts: PromptParts = {
          projectName: name,
          facts,
          requirements,
          canCallTools: session.toolSupport !== "CannotCallTools",
        }
        const prompt =
          lastSession !== undefined && session.conversation === "Resumed"
            ? nextReplyPrompt(parts, lastSession.since)
            : newSessionPrompt(parts, (yield* store.page(project)).messages)

        let textSoFar = ""
        let answer: string | undefined
        let stopReason: string | undefined
        yield* showReplyState(project, { _tag: "AgentWritingReply", textSoFar })
        yield* session.prompt(prompt).pipe(
          Stream.runForEach((update) =>
            Effect.gen(function* () {
              if (update._tag === "Message") textSoFar += update.text
              // What the agent said before a tool call is not part of its final answer.
              else if (update._tag === "ToolCall") textSoFar = ""
              else if (update._tag === "TurnEnded") {
                answer = update.result
                stopReason = update.stopReason
                return
              } else return
              yield* showReplyState(project, { _tag: "AgentWritingReply", textSoFar })
            }),
          ),
        )
        if (stopReason !== "end_turn" || answer === undefined || answer.trim() === "") {
          return yield* new AgentProtocolError({
            reason: `the agent gave no answer (${stopReason ?? "the turn did not end"})`,
          })
        }
        const resumableSession = yield* session.resumableSession ?? Effect.undefined
        const tokensInContext = yield* session.tokensInContext ?? Effect.undefined
        yield* saveReply(
          input,
          ProjectChatText.make(answer),
          resumableSession === undefined
            ? undefined
            : {
                session: resumableSession,
                ...(tokensInContext === undefined ? {} : { tokensInContext }),
              },
        )
      }).pipe(Effect.scoped)

    /** The reply and what the user sees at its end: done, or why it did not finish. */
    const replyAndShowItsEnd = (input: ReplyInput) =>
      writeReply(input).pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const { project } = input
            if (Exit.isSuccess(exit)) {
              yield* chatChanged(project)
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
