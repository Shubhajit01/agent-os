import {
  type ChatTurnUpdate,
  effortLimitOfRequirement,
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
import { Effect, Layer, Stream } from "effect"
import {
  type AgentJsonTurnProgress,
  AgentRuntime,
  Agents,
  agentJsonTurnProgress,
  jsonSchemaOf,
} from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ChangeManager } from "../../planning/index.ts"
import { Projects } from "../../project/index.ts"
import { Spending } from "../../spending/index.ts"
import { type ChangeError, ProjectStateStore } from "../../state/index.ts"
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

/**
 * The prompt of one turn: the instructions, the requirement's first text and the whole chat
 * so far (the last message is the user's new one). Each turn is a new agent session, so the
 * stored messages are the agent's only memory of the chat.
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
    '- "reply": your message to the user.',
    '- "structured": the requirement so far (goal, acceptanceCriteria, constraints,',
    "  outOfScope), when you can write it. Give the whole form each time; leave it out when",
    "  you cannot write it yet.",
    "",
    ...(replaced === undefined ? [] : replacedRequirementLines(replaced)),
    `Requirement (the user's first text): ${requirement.text}`,
    ...(requirement.structured === undefined
      ? []
      : [`Structured form so far: ${JSON.stringify(requirement.structured)}`]),
    "",
    "Chat so far:",
    ...messages.map((m) => `${m.role === "user" ? "User" : "You"}: ${m.text}`),
  ].join("\n")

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
 * (docs/requirements.md). One agent session per turn, `read-only`, in the project's
 * repo; it stops when the turn ends. Changes are made by this daemon for the local user.
 * A change (`replaces`) is locked in one transaction with the discard of the old work.
 * Needs `Projects`, `Agents`, `AgentRuntime`, `Spending`, `ProjectStateStore`,
 * `ChangeManager` and `DeviceIdentity`.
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
    const actor = { kind: "daemon", id: device.deviceId } as const

    const saveUserMessage = (project: ProjectId, id: RequirementId, text: RequirementMessageText) =>
      state.applyChange(
        project,
        { type: "requirement.message", payload: { requirement: id, role: "user", text } },
        actor,
      )

    /** The prompt of the turn, with the user's new message, which is saved already. */
    const promptWithChatSoFar = (project: ProjectId, id: RequirementId) =>
      Effect.gen(function* () {
        const requirement = yield* draft(project, id)
        const replaced =
          requirement.replaces === undefined
            ? undefined
            : yield* state.requirement(project, requirement.replaces)
        return refinementPrompt(requirement, yield* state.messages(project, id), replaced)
      })

    /** The agent's reply and, when there is one, the structured form: one transaction. */
    const saveAgentTurn = (project: ProjectId, id: RequirementId, turn: RefinementTurn) =>
      state.transaction(
        Effect.gen(function* () {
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

    /** Passes each update on; the last one, `ChatTurnFinished`, after its turn is saved. */
    const saveTurnWhenFinished = (
      project: ProjectId,
      id: RequirementId,
      update: ChatTurnUpdate,
    ): Effect.Effect<ChatTurnUpdate, ChangeError> =>
      update._tag === "ChatTurnFinished"
        ? Effect.as(saveAgentTurn(project, id, update.turn), update)
        : Effect.succeed(update)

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
            yield* saveUserMessage(project, id, text)
            const prompt = yield* promptWithChatSoFar(project, id)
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
                modelSettingsForRequirement(
                  agent.modelSettings,
                  effortLimitOfRequirement(requirement),
                ),
                { _tag: "RequirementChat" },
              ),
              prompt,
              schema: RefinementTurn,
              what: "a refinement turn",
            }).pipe(
              Stream.provideService(AgentRuntime, runtime),
              Stream.mapAccum(() => "", chatUpdatesOfTurnProgress),
              Stream.mapEffect((update) => saveTurnWhenFinished(project, id, update)),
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
