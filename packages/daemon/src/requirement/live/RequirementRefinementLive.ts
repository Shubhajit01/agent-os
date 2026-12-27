import {
  type AgentName,
  type ChatTurnUpdate,
  MAX_FILES_OF_SMALL_WORK,
  modelSettingsForRequirement,
  NotStructured,
  type ProjectId,
  RefinementTurn,
  type Requirement,
  type RequirementId,
  RequirementLocked,
  type RequirementMessage,
  type RequirementMessageText,
  sessionModelRequestFor,
} from "@agent-os/domain"
import { Effect, Layer, Option, Stream } from "effect"
import {
  type AgentJsonTurnProgress,
  AgentRuntime,
  Agents,
  agentJsonTurnProgress,
  jsonSchemaOf,
  type ResumableSession,
} from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ChangeManager } from "../../planning/index.ts"
import { Projects } from "../../project/index.ts"
import { Spending } from "../../spending/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { RequirementChatSessions } from "../RequirementChatSessions.ts"
import { RequirementRefinement } from "../RequirementRefinement.ts"
import { replyWrittenSoFar } from "./ReplyWrittenSoFar.ts"

/** The JSON Schema of a turn's answer: the `outputSchema` of every refinement prompt. */
export const REFINEMENT_OUTPUT_SCHEMA = jsonSchemaOf(RefinementTurn)

/**
 * For a change (`req change`): the requirement it replaces. The user's text says only what is
 * different, so the agent starts from the old structured form.
 */
const replacedRequirementLines = (replaced: Requirement): ReadonlyArray<string> => [
  "This requirement replaces an older one. The user's first text says what changes. Start from",
  "the older structured form and give the whole new form.",
  `Older requirement: ${replaced.text}`,
  ...(replaced.structured === undefined
    ? []
    : [`Older structured form: ${JSON.stringify(replaced.structured)}`]),
  "",
]

const chatLine = ({ role, text }: RequirementMessage) =>
  `${role === "user" ? "User" : "You"}: ${text}`

/**
 * The prompt for a new agent session: the instructions, the requirement's first text and the whole
 * chat so far (the last message is the user's new one). The stored messages are all that the agent
 * knows of the chat.
 */
export const refinementPrompt = (
  requirement: Requirement,
  messages: ReadonlyArray<RequirementMessage>,
  replaced?: Requirement,
): string =>
  [
    "You help a user shape one software requirement for the repository in your working folder.",
    "Read the code when it helps you ask better questions. Do not change any file.",
    "Ask at most one short question per reply. When the requirement is clear enough, say so.",
    "Answer as JSON with two fields:",
    '- "reply": your message to the user, in at most three short sentences. Do not repeat',
    "  the structured form in it.",
    '- "structured": the requirement so far (goal, acceptanceCriteria, constraints,',
    "  outOfScope), when you can write it. Give the whole form when it is new or when anything in it",
    "  changes. Leave it out when you cannot write it yet, or when nothing in it changes: Agent OS",
    "  keeps the last one.",
    '- "structured.smallWork": only when you have read the code and the whole requirement is one small',
    `  change: at most ${MAX_FILES_OF_SMALL_WORK} files with tests, clear steps, and no new or changed interface that other`,
    '  code uses. "taskTitle": the change in one line. "files": every file to create, change, rename',
    "  (old and new path) or delete, relative to the repository. It then gets no separate plan. Leave",
    "  smallWork out when you are not sure.",
    "",
    ...(replaced === undefined ? [] : replacedRequirementLines(replaced)),
    `Requirement (the user's first text): ${requirement.text}`,
    ...(requirement.structured === undefined
      ? []
      : [`Structured form so far: ${JSON.stringify(requirement.structured)}`]),
    "",
    "Chat so far:",
    ...messages.map(chatLine),
  ].join("\n")

/** The prompt for the agent session of the last reply, which knows the chat until then. */
export const nextMessagePrompt = (newText: RequirementMessageText): string =>
  [
    "Files may have changed since your last reply. Read a file again only if your reply needs it.",
    "Answer as JSON with the same fields as before.",
    "",
    `User: ${newText}`,
  ].join("\n")

/** A reply that the agent finished, and what the next one needs to continue its session. */
interface FinishedReply {
  readonly project: ProjectId
  readonly requirement: RequirementId
  readonly agent: AgentName
  readonly turn: RefinementTurn
  readonly resumableSession: ResumableSession | undefined
  readonly messagesThatAgentKnows: number
}

/**
 * The chat updates of one step of the agent's turn: the reply when it grew (the state is the
 * reply shown last), or `ChatTurnFinished` with the decoded turn.
 */
const chatUpdatesOfTurnProgress = (
  replyShown: string,
  progress: AgentJsonTurnProgress<RefinementTurn>,
): readonly [string, ReadonlyArray<ChatTurnUpdate>] => {
  if (progress._tag === "AnswerDecoded") {
    return [replyShown, [{ _tag: "ChatTurnFinished", turn: progress.answer }]]
  }
  const reply = replyWrittenSoFar(progress.text)
  if (reply === undefined || reply === replyShown) return [replyShown, []]
  return [reply, [{ _tag: "AgentWritingReply", textSoFar: reply }]]
}

/**
 * `RequirementRefinement` on the Core state and the default agent
 * (docs/requirements.md). Each turn starts the agent `read-only` in the project's repo and stops
 * it at the end; the next turn resumes the same session (`RequirementChatSessions`).
 * Changes are made by this daemon for the local user.
 * A change (`replaces`) is locked in one transaction with the discard of the old work.
 * Needs `Projects`, `Agents`, `AgentRuntime`, `Spending`, `ProjectStateStore`,
 * `ChangeManager`, `RequirementChatSessions` and `DeviceIdentity`.
 */
export const RequirementRefinementLive = Layer.effect(
  RequirementRefinement,
  Effect.gen(function* () {
    const projects = yield* Projects
    const agents = yield* Agents
    const runtime = yield* AgentRuntime
    const spending = yield* Spending
    const state = yield* ProjectStateStore
    const changes = yield* ChangeManager
    const device = yield* DeviceIdentity
    const chatSessions = yield* RequirementChatSessions
    const actor = { kind: "daemon", id: device.deviceId } as const

    const saveUserMessage = (project: ProjectId, id: RequirementId, text: RequirementMessageText) =>
      state.applyChange(
        project,
        { type: "requirement.message", payload: { requirement: id, role: "user", text } },
        actor,
      )

    /**
     * One transaction, so a message is never stored while the session that does not know it stays
     * for a later turn.
     */
    const saveUserMessageAndTakeSession = (
      project: ProjectId,
      id: RequirementId,
      text: RequirementMessageText,
      agent: AgentName,
    ) =>
      state.transaction(
        Effect.gen(function* () {
          yield* saveUserMessage(project, id, text)
          const messages = yield* state.messages(project, id)
          const lastSession = yield* chatSessions.take(project, id, agent)
          return { messages, lastSession }
        }),
      )

    const promptWithWholeChat = (
      project: ProjectId,
      requirement: Requirement,
      messages: ReadonlyArray<RequirementMessage>,
    ) =>
      Effect.gen(function* () {
        const replaced =
          requirement.replaces === undefined
            ? undefined
            : yield* state.requirement(project, requirement.replaces)
        return refinementPrompt(requirement, messages, replaced)
      })

    const saveSessionForNextReply = (reply: FinishedReply) =>
      Effect.gen(function* () {
        const { project, requirement, agent, messagesThatAgentKnows, resumableSession } = reply
        const messages = yield* state.messages(project, requirement)
        // Not when another message came while the agent wrote. A session that another reply saved
        // since then does not know this reply either.
        const agentKnowsWholeChat = messages.length === messagesThatAgentKnows
        if (resumableSession === undefined || !agentKnowsWholeChat) {
          return yield* chatSessions.forget(project, requirement)
        }
        yield* chatSessions.save(project, requirement, agent, resumableSession)
      })

    /** The agent's reply, the structured form if there is one, and its session: one transaction. */
    const saveFinishedReply = (reply: FinishedReply) => {
      const { project, requirement: id, turn } = reply
      return state.transaction(
        Effect.gen(function* () {
          yield* saveSessionForNextReply(reply)
          yield* state.applyChange(
            project,
            {
              type: "requirement.message",
              payload: { requirement: id, role: "agent", text: turn.reply },
            },
            actor,
          )
          if (turn.structured !== undefined) {
            yield* state.applyChange(
              project,
              {
                type: "requirement.shaped",
                payload: { requirement: id, structured: turn.structured },
              },
              actor,
            )
          }
        }),
      )
    }

    /** The requirement, if it is a draft. */
    const draft = (project: ProjectId, id: RequirementId) =>
      Effect.gen(function* () {
        const requirement = yield* state.requirement(project, id)
        if (requirement.status !== "draft") {
          return yield* new RequirementLocked({ requirement: id, status: requirement.status })
        }
        return requirement
      })

    return RequirementRefinement.of({
      chat: (project, id, text) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const { path } = yield* projects.get(project)
            const requirement = yield* draft(project, id)
            // Before the user's message is stored: no agent means no turn at all.
            const agent = yield* agents.default
            const { messages, lastSession } = yield* saveUserMessageAndTakeSession(
              project,
              id,
              text,
              agent.name,
            )
            return agentJsonTurnProgress({
              launch: agent.launch,
              cwd: path,
              access: "read-only",
              recordUsage: yield* spending.recorderForNewRun({
                project,
                agent: agent.name,
                work: { _tag: "RequirementChat", requirement: id },
              }),
              model: sessionModelRequestFor(
                modelSettingsForRequirement(agent.modelSettings, requirement.effortLimit),
                { _tag: "RequirementChat" },
              ),
              prompt: yield* promptWithWholeChat(project, requirement, messages),
              ...(Option.isNone(lastSession)
                ? {}
                : { resume: { session: lastSession.value, prompt: nextMessagePrompt(text) } }),
              schema: RefinementTurn,
              what: "a refinement turn",
            }).pipe(
              Stream.provideService(AgentRuntime, runtime),
              Stream.tap((progress) =>
                progress._tag === "AnswerDecoded"
                  ? saveFinishedReply({
                      project,
                      requirement: id,
                      agent: agent.name,
                      turn: progress.answer,
                      resumableSession: progress.resumableSession,
                      messagesThatAgentKnows: messages.length,
                    })
                  : Effect.void,
              ),
              Stream.mapAccum(() => "", chatUpdatesOfTurnProgress),
            )
          }),
        ),

      messages: (project, id) =>
        Effect.gen(function* () {
          yield* state.requirement(project, id)
          return yield* state.messages(project, id)
        }),

      lock: (project, id) =>
        Effect.gen(function* () {
          const requirement = yield* draft(project, id)
          if (requirement.structured === undefined) {
            return yield* new NotStructured({ requirement: id })
          }
          yield* state.transaction(
            Effect.gen(function* () {
              yield* state.applyChange(
                project,
                { type: "requirement.locked", payload: { requirement: id } },
                actor,
              )
              yield* changes.discardWorkOfReplacedRequirement(project, requirement)
            }),
          )
          return yield* state.requirement(project, id).pipe(
            // The row was just written in this daemon: it is there.
            Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
          )
        }),

      discardDraft: (project, id) =>
        Effect.gen(function* () {
          yield* draft(project, id)
          yield* state.applyChange(
            project,
            { type: "requirement.discarded", payload: { requirement: id } },
            actor,
          )
          return yield* state.requirement(project, id)
        }),
    })
  }),
)
