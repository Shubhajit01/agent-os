import {
  type ProjectChatText,
  type ProjectId,
  type Requirement,
  RequirementText,
  requirementDisplayName,
  type Task,
} from "@agent-os/domain"
import { Effect, Layer, Option, Schema } from "effect"
import { type AgentTool, type AgentToolAnswer, jsonSchemaOf, RunLog } from "../../agent/index.ts"
import { Permissions } from "../../permission/index.ts"
import { Requirements } from "../../requirement/index.ts"
import { Settings } from "../../settings/index.ts"
import { Spending } from "../../spending/index.ts"
import { DaemonEvents, ProjectStateStore } from "../../state/index.ts"
import { ProjectChatStore } from "../ProjectChatStore.ts"
import { ProjectChatTools } from "../ProjectChatTools.ts"
import { shortName } from "./projectFacts.ts"

/** A longer answer is cut, so one long log does not fill the session. */
export const TOOL_ANSWER_LENGTH = 12_000
const LOG_LENGTH = 6_000
const HISTORY_ENTRIES = 30
export const DRAFTS_PER_MESSAGE = 3

const NoInput = Schema.Struct({})
const RequirementNumberInput = Schema.Struct({ number: Schema.Int })
const DraftInput = Schema.Struct({ ask: Schema.NonEmptyString })

const result = (value: unknown): AgentToolAnswer => {
  const text = JSON.stringify(value)
  return {
    _tag: "ToolGaveResult",
    text: text.length > TOOL_ANSWER_LENGTH ? `${text.slice(0, TOOL_ANSWER_LENGTH)}… (cut)` : text,
  }
}

const refused = (reason: string): AgentToolAnswer => ({ _tag: "ToolRefused", reason })

/** A tool of Agent OS from its input schema. A wrong input or an error refuses the call. */
const tool = <S extends Schema.Top & { readonly DecodingServices: never }, E>(definition: {
  readonly name: string
  readonly description: string
  readonly input: S
  readonly run: (input: S["Type"]) => Effect.Effect<AgentToolAnswer, E>
}): AgentTool => ({
  name: definition.name,
  description: definition.description,
  inputSchema: jsonSchemaOf(definition.input),
  run: (input) =>
    Schema.decodeUnknownEffect(definition.input)(input).pipe(
      Effect.matchEffect({
        onFailure: (error) => Effect.succeed(refused(`wrong input: ${error.message}`)),
        onSuccess: (decoded) =>
          definition
            .run(decoded)
            .pipe(
              Effect.catch((error) =>
                Effect.logWarning(`The tool ${definition.name} failed`, error).pipe(
                  Effect.as(refused("Agent OS could not do this now")),
                ),
              ),
            ),
      }),
    ),
})

const summaryOfRequirement = (requirement: Requirement) => ({
  requirement: `REQ-${requirement.number}`,
  name: shortName(requirement),
  status: requirement.status,
})

const summaryOfTask = (task: Task) => ({
  task: `TASK-${task.number}`,
  title: task.spec.title,
  status: task.status,
  ...(task.note === undefined ? {} : { note: task.note }),
  ...(task.pr === undefined ? {} : { pullRequest: task.pr }),
})

/** The words of the user stay in the draft, also when the agent writes the ask in another way. */
export const draftText = (ask: string, userMessage: ProjectChatText): RequirementText =>
  RequirementText.make(`${ask}\n\nIn your words: ${userMessage}`)

/**
 * `ProjectChatTools` on the use cases of the pages. Needs `Requirements`, `ProjectStateStore`,
 * `RunLog`, `Spending`, `Settings`, `Permissions`, `ProjectChatStore` and `DaemonEvents`.
 */
export const ProjectChatToolsLive = Layer.effect(
  ProjectChatTools,
  Effect.gen(function* () {
    const requirements = yield* Requirements
    const state = yield* ProjectStateStore
    const runLog = yield* RunLog
    const spending = yield* Spending
    const settings = yield* Settings
    const permissions = yield* Permissions
    const chat = yield* ProjectChatStore
    const events = yield* DaemonEvents

    const requirementOfNumber = (project: ProjectId, number: number) =>
      Effect.map(requirements.list(project), (all) =>
        all.find((requirement) => requirement.number === number),
      )

    const taskOfNumber = (project: ProjectId, number: number) =>
      Effect.map(state.tasks(project), (all) => all.find((task) => task.number === number))

    const endOfLastLog = (project: ProjectId, task: Task) =>
      Effect.gen(function* () {
        const attempt = (yield* runLog.attempts(project, task.id)).at(-1)
        if (attempt === undefined) return ""
        const lines = yield* runLog.linesSoFar(project, task.id, attempt)
        return lines
          .map(({ update }) => JSON.stringify(update))
          .join("\n")
          .slice(-LOG_LENGTH)
      })

    const readRequirement = (project: ProjectId, number: number) =>
      Effect.gen(function* () {
        const found = yield* requirementOfNumber(project, number)
        if (found === undefined) return refused(`no REQ-${number}`)
        const detail = yield* requirements.get(project, found.id)
        return result({
          ...summaryOfRequirement(detail.requirement),
          text: detail.requirement.text,
          structured: detail.requirement.structured,
          openDiscussions: detail.openDiscussions,
          tasks: detail.tasks.map(summaryOfTask),
        })
      })

    const readTask = (project: ProjectId, number: number) =>
      Effect.gen(function* () {
        const found = yield* taskOfNumber(project, number)
        if (found === undefined) return refused(`no TASK-${number}`)
        return result({
          ...summaryOfTask(found),
          instructions: found.spec.instructions,
          acceptanceCriteria: found.spec.acceptanceCriteria,
          attempts: found.attempts,
          endOfLog: yield* endOfLastLog(project, found),
        })
      })

    const readingTools = (project: ProjectId): ReadonlyArray<AgentTool> => [
      tool({
        name: "list_requirements",
        description: "Every requirement of the project: REQ number, name and status.",
        input: NoInput,
        run: () =>
          Effect.map(requirements.list(project), (all) => result(all.map(summaryOfRequirement))),
      }),
      tool({
        name: "read_requirement",
        description: "One requirement: its text, structured form and tasks. number: 3 for REQ-3.",
        input: RequirementNumberInput,
        run: ({ number }) => readRequirement(project, number),
      }),
      tool({
        name: "list_tasks",
        description: "Every task of the project: TASK number, title, status and pull request.",
        input: NoInput,
        run: () => Effect.map(state.tasks(project), (all) => result(all.map(summaryOfTask))),
      }),
      tool({
        name: "read_task",
        description: "One task with the end of its last log. number: 4 for TASK-4.",
        input: RequirementNumberInput,
        run: ({ number }) => readTask(project, number),
      }),
      tool({
        name: "read_activity",
        description: "The last changes of the project, newest first.",
        input: NoInput,
        run: () =>
          Effect.map(
            state.projectHistory(project, { before: undefined, limit: HISTORY_ENTRIES }),
            (page) => result(page.entries.map(({ at, change }) => ({ at, change }))),
          ),
      }),
      tool({
        name: "read_usage",
        description: "What the agents used and cost for each requirement and task.",
        input: NoInput,
        run: () => Effect.map(spending.ofProject(project), result),
      }),
      tool({
        name: "read_settings",
        description: "The settings of this computer and how much the agents may do on their own.",
        input: NoInput,
        run: () =>
          Effect.gen(function* () {
            return result({
              settings: yield* settings.get,
              autonomy: yield* permissions.autonomyOf(project),
            })
          }),
      }),
      tool({
        name: "read_permissions",
        description: "The tool calls that wait for the user's answer, and the user's rules.",
        input: NoInput,
        run: () => Effect.map(permissions.overview(project), result),
      }),
    ]

    const draftsSinceUnansweredMessage = (project: ProjectId) =>
      Effect.map(chat.messagesSinceUnansweredMessage(project), (messages) =>
        Option.getOrElse(messages, () => []).flatMap(({ content }) =>
          content._tag === "DraftStarted" ? [content.requirement] : [],
        ),
      )

    /** The draft and its message in the chat, together or not at all. */
    const addDraftToChat = (project: ProjectId, text: RequirementText) =>
      state.transaction(
        Effect.gen(function* () {
          const draft = yield* requirements.add(project, text)
          yield* chat.append(project, { _tag: "DraftStarted", requirement: draft.id })
          return draft
        }),
      )

    const startRequirementTool = (project: ProjectId, userMessage: ProjectChatText): AgentTool => {
      let startedInThisReply = 0
      return tool({
        name: "start_requirement",
        description:
          "Starts a draft requirement from what the user asks. ask: the change in clear words, with the needed context from the chat. Agent OS adds the user's own words. The user then shapes the draft.",
        input: DraftInput,
        run: ({ ask }) =>
          Effect.gen(function* () {
            const drafts = yield* draftsSinceUnansweredMessage(project)
            // "Try again": an earlier try of this reply made these drafts already.
            if (drafts.length > startedInThisReply) {
              return refused(
                "You already started a draft for this message. Tell the user about it.",
              )
            }
            if (drafts.length >= DRAFTS_PER_MESSAGE) {
              return refused(`At most ${DRAFTS_PER_MESSAGE} drafts for one message`)
            }
            startedInThisReply += 1
            const draft = yield* addDraftToChat(project, draftText(ask, userMessage)).pipe(
              Effect.onError(() => Effect.sync(() => (startedInThisReply -= 1))),
            )
            yield* events.publish({ _tag: "ProjectChatChanged", project })
            return result({
              started: `REQ-${draft.number}`,
              name: requirementDisplayName(draft),
            })
          }),
      })
    }

    return ProjectChatTools.of({
      toolsForReply: ({ project, userMessage }) => [
        ...readingTools(project),
        startRequirementTool(project, userMessage),
      ],
    })
  }),
)
