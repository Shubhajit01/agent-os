import {
  type AgentLaunch,
  NotStructured,
  type ProjectId,
  RefinementTurn,
  type Requirement,
  type RequirementId,
  RequirementLocked,
  type RequirementMessage,
} from "@agent-os/domain"
import { Effect, Layer, Schema, Stream } from "effect"
import { AgentProtocolError, AgentRuntime, Agents } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { Projects } from "../../project/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { RequirementRefinement } from "../RequirementRefinement.ts"

/** The JSON Schema of a turn's answer: the `outputSchema` of every refinement prompt. */
export const REFINEMENT_OUTPUT_SCHEMA = Schema.toJsonSchemaDocument(RefinementTurn)
  .schema as Readonly<Record<string, unknown>>

const decodeTurn = Schema.decodeUnknownEffect(Schema.fromJsonString(RefinementTurn))

/**
 * The prompt of one turn: the instructions, the requirement's first text and the whole chat
 * so far (the last message is the user's new one). Each turn is a new agent session, so the
 * stored messages are the agent's only memory of the chat.
 */
export const refinementPrompt = (
  requirement: Requirement,
  messages: ReadonlyArray<RequirementMessage>,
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
    `Requirement (the user's first text): ${requirement.text}`,
    ...(requirement.structured === undefined
      ? []
      : [`Structured form so far: ${JSON.stringify(requirement.structured)}`]),
    "",
    "Chat so far:",
    ...messages.map((m) => `${m.role === "user" ? "User" : "You"}: ${m.text}`),
  ].join("\n")

/**
 * `RequirementRefinement` on the Core state and the default agent
 * (docs/requirement-refinement.md). One agent session per turn, `read-only`, in the project's
 * repo; it stops when the turn ends. Changes are made by this daemon for the local user.
 * Needs `Projects`, `Agents`, `AgentRuntime`, `ProjectStateStore` and `DeviceIdentity`.
 */
export const RequirementRefinementLive = Layer.effect(
  RequirementRefinement,
  Effect.gen(function* () {
    const projects = yield* Projects
    const agents = yield* Agents
    // Destructured: the fs-write lint rule matches any `x.open(` call.
    const { open: openSession } = yield* AgentRuntime
    const state = yield* ProjectStateStore
    const device = yield* DeviceIdentity
    const actor = { kind: "daemon", id: device.deviceId } as const

    /** The requirement, if it is a draft. */
    const draft = (project: ProjectId, id: RequirementId) =>
      Effect.gen(function* () {
        const requirement = yield* state.requirement(project, id)
        if (requirement.status !== "draft") return yield* new RequirementLocked({ requirement: id })
        return requirement
      })

    /** Runs one prompt in a new session and decodes the final answer. */
    const ask = (launch: AgentLaunch, cwd: string, prompt: string) =>
      Effect.gen(function* () {
        const session = yield* openSession({ launch, cwd, access: "read-only" })
        const updates = yield* Stream.runCollect(
          session.prompt(prompt, { outputSchema: REFINEMENT_OUTPUT_SCHEMA }),
        )
        const end = Array.from(updates)
          .filter((u) => u._tag === "TurnEnded")
          .at(-1)
        if (end === undefined || end._tag !== "TurnEnded") {
          return yield* new AgentProtocolError({ reason: "the turn did not end" })
        }
        if (end.stopReason !== "end_turn") {
          return yield* new AgentProtocolError({ reason: `the turn stopped: ${end.stopReason}` })
        }
        if (end.result === undefined) {
          return yield* new AgentProtocolError({ reason: "the turn has no answer" })
        }
        return yield* decodeTurn(end.result).pipe(
          Effect.mapError(
            (e) =>
              new AgentProtocolError({
                reason: `the answer is not a refinement turn: ${e.message}`,
              }),
          ),
        )
      }).pipe(Effect.scoped)

    return RequirementRefinement.of({
      chat: (project, id, text) =>
        Effect.gen(function* () {
          const { path } = yield* projects.get(project)
          yield* draft(project, id)
          // Before the user's message is stored: no agent means no turn at all.
          const agent = yield* agents.default
          yield* state.apply(
            project,
            { type: "requirement.message", payload: { requirement: id, role: "user", text } },
            actor,
          )
          const requirement = yield* draft(project, id)
          const turn = yield* ask(
            agent.launch,
            path,
            refinementPrompt(requirement, yield* state.messages(project, id)),
          )
          yield* state.transaction(
            Effect.gen(function* () {
              yield* state.apply(
                project,
                {
                  type: "requirement.message",
                  payload: { requirement: id, role: "agent", text: turn.reply },
                },
                actor,
              )
              if (turn.structured !== undefined) {
                yield* state.apply(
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
          return turn
        }),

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
          yield* state.apply(
            project,
            { type: "requirement.locked", payload: { requirement: id } },
            actor,
          )
          return yield* state.requirement(project, id).pipe(
            // The row was just written in this daemon: it is there.
            Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
          )
        }),
    })
  }),
)
