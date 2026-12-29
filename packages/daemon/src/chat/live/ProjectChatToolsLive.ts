import {
  AutonomyLevel,
  PermissionAnswer,
  type ProjectChatText,
  type ProjectId,
  type ProposedChange,
  ReplaceableRequirementStatus,
  type Requirement,
  RequirementName,
  RequirementText,
  requirementDisplayName,
  SettingKey,
  type Task,
  taskCanBeRetried,
} from "@agent-os/domain"
import { Effect, Layer, Option, Schema } from "effect"
import { type AgentTool, type AgentToolAnswer, jsonSchemaOf, RunLog } from "../../agent/index.ts"
import { Scheduler } from "../../execution/index.ts"
import { Permissions } from "../../permission/index.ts"
import { AppRunCommands, AppRuns } from "../../project/index.ts"
import { Requirements } from "../../requirement/index.ts"
import { decodeSettingValue, Settings } from "../../settings/index.ts"
import { Spending } from "../../spending/index.ts"
import { DaemonEvents, ProjectStateStore } from "../../state/index.ts"
import { ProjectChatStore } from "../ProjectChatStore.ts"
import { ProjectChatTools } from "../ProjectChatTools.ts"
import { ProposalCards } from "../ProposalCards.ts"
import { shortName } from "./projectFacts.ts"

/** A longer answer is cut, so one long log does not fill the session. */
export const TOOL_ANSWER_LENGTH = 12_000
const LOG_LENGTH = 6_000
const HISTORY_ENTRIES = 30
export const DRAFTS_PER_MESSAGE = 3

const NoInput = Schema.Struct({})
const RequirementNumberInput = Schema.Struct({ number: Schema.Int })
const DraftInput = Schema.Struct({ ask: Schema.NonEmptyString })
const RenameInput = Schema.Struct({ number: Schema.Int, name: RequirementName })
const SettingInput = Schema.Struct({ key: SettingKey, value: Schema.String })
const AutonomyInput = Schema.Struct({ autonomy: AutonomyLevel })
const PermissionAnswerInput = Schema.Struct({ request: Schema.String, answer: PermissionAnswer })

const isReplaceable = Schema.is(ReplaceableRequirementStatus)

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
 * `RunLog`, `Spending`, `Settings`, `Permissions`, `Scheduler`, `AppRuns`, `AppRunCommands`,
 * `ProposalCards`, `ProjectChatStore` and `DaemonEvents`.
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
    const scheduler = yield* Scheduler
    const appRuns = yield* AppRuns
    const appRunCommands = yield* AppRunCommands
    const cards = yield* ProposalCards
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

    const renameTool = (project: ProjectId): AgentTool =>
      tool({
        name: "rename_requirement",
        description: "Changes the name of a requirement at once. number: 3 for REQ-3.",
        input: RenameInput,
        run: ({ number, name }) =>
          Effect.gen(function* () {
            const found = yield* requirementOfNumber(project, number)
            if (found === undefined) return refused(`no REQ-${number}`)
            yield* requirements.changeName(project, found.id, name)
            return result({ renamed: `REQ-${number}`, name })
          }),
      })

    const pauseTool = (project: ProjectId): AgentTool =>
      tool({
        name: "pause_work",
        description:
          "Pauses the work of the project at once and stops the tasks that agents work on now. Use it only when the user asks for it. The user can resume.",
        input: NoInput,
        run: () =>
          Effect.gen(function* () {
            if ((yield* scheduler.status(project)).reason?._tag === "PausedByUser") {
              return refused("The work is paused already")
            }
            yield* scheduler.pause(project)
            yield* chat.append(project, { _tag: "WorkPausedFromChat" })
            yield* events.publish({ _tag: "ProjectChatChanged", project })
            return result({ paused: true })
          }),
      })

    const showCard = (project: ProjectId, change: ProposedChange) =>
      Effect.as(
        cards.propose(project, change),
        result({ card: "The user sees it now. Nothing changes until the user clicks it." }),
      )

    /** A card for the requirement with this number, or why there is none. */
    const cardForRequirement = (
      project: ProjectId,
      number: number,
      changeFor: (requirement: Requirement) => ProposedChange | string,
    ) =>
      Effect.gen(function* () {
        const found = yield* requirementOfNumber(project, number)
        if (found === undefined) return refused(`no REQ-${number}`)
        const change = changeFor(found)
        return typeof change === "string" ? refused(change) : yield* showCard(project, change)
      })

    const proposeSetting = (project: ProjectId, { key, value }: typeof SettingInput.Type) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.result(decodeSettingValue(key, value))
        if (decoded._tag === "Failure") return refused(`wrong value: ${decoded.failure.reason}`)
        const valueNow = String((yield* settings.get)[key])
        const newValue = String(decoded.success)
        if (newValue === valueNow) return refused(`${key} is ${valueNow} already`)
        return yield* showCard(project, { _tag: "ChangeSetting", key, valueNow, newValue })
      })

    const proposeAutonomy = (project: ProjectId, newAutonomy: AutonomyLevel) =>
      Effect.gen(function* () {
        const autonomyNow = yield* permissions.autonomyOf(project)
        if (newAutonomy === autonomyNow) return refused(`It is ${autonomyNow} already`)
        return yield* showCard(project, { _tag: "ChangeAutonomy", autonomyNow, newAutonomy })
      })

    const proposePermissionAnswer = (
      project: ProjectId,
      { request, answer }: typeof PermissionAnswerInput.Type,
    ) =>
      Effect.gen(function* () {
        const { waitingRequests } = yield* permissions.overview(project)
        const waiting = waitingRequests.find(({ id }) => id === request)
        if (waiting === undefined) return refused("No tool call waits with this ID")
        return yield* showCard(project, {
          _tag: "AnswerPermissionRequest",
          request: waiting.id,
          task: waiting.task,
          toolCall: waiting.toolCall,
          answer,
        })
      })

    const proposeRetry = (project: ProjectId, number: number) =>
      Effect.gen(function* () {
        const task = yield* taskOfNumber(project, number)
        if (task === undefined) return refused(`no TASK-${number}`)
        const requirement = (yield* requirements.list(project)).find(
          ({ id }) => id === task.requirementId,
        )
        if (requirement === undefined || !taskCanBeRetried(task, requirement)) {
          return refused(`TASK-${number} cannot be tried again`)
        }
        return yield* showCard(project, { _tag: "RetryTask", task: task.id })
      })

    const proposeResume = (project: ProjectId) =>
      Effect.gen(function* () {
        const { reason } = yield* scheduler.status(project)
        if (reason === undefined) return refused("The work is not paused")
        return yield* showCard(project, { _tag: "ResumeWork", reason })
      })

    const proposeRunApp = (project: ProjectId) =>
      Effect.gen(function* () {
        if ((yield* appRuns.statusOf(project))._tag !== "NotRunning") {
          return refused("The app runs already")
        }
        const state = yield* appRunCommands.commandStateOf(project)
        if (state._tag === "NoAppRunCommandFound") {
          return refused("Agent OS knows no command that starts the app")
        }
        return yield* showCard(project, {
          _tag: "RunApp",
          command: state._tag === "Confirmed" ? state.command : state.found,
        })
      })

    /** Each one only puts a card in the chat: the user's click makes the change. */
    const proposingTools = (project: ProjectId): ReadonlyArray<AgentTool> => [
      tool({
        name: "propose_setting",
        description: "Shows a card to change one setting of this computer (see read_settings).",
        input: SettingInput,
        run: (input) => proposeSetting(project, input),
      }),
      tool({
        name: "propose_autonomy",
        description: "Shows a card to change how much the agents may do on their own.",
        input: AutonomyInput,
        run: ({ autonomy }) => proposeAutonomy(project, autonomy),
      }),
      tool({
        name: "propose_permission_answer",
        description:
          "Shows a card to answer a tool call that waits (request: its ID from read_permissions).",
        input: PermissionAnswerInput,
        run: (input) => proposePermissionAnswer(project, input),
      }),
      tool({
        name: "propose_lock_and_plan",
        description: "Shows a card to lock a draft requirement and plan its tasks.",
        input: RequirementNumberInput,
        run: ({ number }) =>
          cardForRequirement(project, number, ({ id, status, structured }) =>
            status !== "draft" || structured === undefined
              ? "Only a draft with a structured form can be locked. The user shapes it in its panel."
              : { _tag: "LockAndPlanRequirement", requirement: id, structured },
          ),
      }),
      tool({
        name: "propose_plan_approval",
        description: "Shows a card to approve the plan of a requirement that waits for it.",
        input: RequirementNumberInput,
        run: ({ number }) =>
          cardForRequirement(project, number, ({ id, status }) =>
            status === "waiting_for_approval"
              ? { _tag: "ApprovePlan", requirement: id }
              : "No plan of it waits for approval",
          ),
      }),
      tool({
        name: "propose_cancel",
        description: "Shows a card to cancel a requirement.",
        input: RequirementNumberInput,
        run: ({ number }) =>
          cardForRequirement(project, number, ({ id, status }) =>
            isReplaceable(status)
              ? { _tag: "CancelRequirement", requirement: id }
              : `A requirement that is ${status} cannot be cancelled`,
          ),
      }),
      tool({
        name: "propose_discard",
        description: "Shows a card to discard a draft requirement.",
        input: RequirementNumberInput,
        run: ({ number }) =>
          cardForRequirement(project, number, ({ id, status }) =>
            status === "draft"
              ? { _tag: "DiscardDraft", requirement: id }
              : "Only a draft can be discarded",
          ),
      }),
      tool({
        name: "propose_retry",
        description: "Shows a card to try a failed task again. number: 4 for TASK-4.",
        input: RequirementNumberInput,
        run: ({ number }) => proposeRetry(project, number),
      }),
      tool({
        name: "propose_resume",
        description: "Shows a card to resume paused work.",
        input: NoInput,
        run: () => proposeResume(project),
      }),
      tool({
        name: "propose_run_app",
        description: "Shows a card to start the project's app.",
        input: NoInput,
        run: () => proposeRunApp(project),
      }),
    ]

    return ProjectChatTools.of({
      toolsForReply: ({ project, userMessage }) => [
        ...readingTools(project),
        startRequirementTool(project, userMessage),
        renameTool(project),
        pauseTool(project),
        ...proposingTools(project),
      ],
    })
  }),
)
