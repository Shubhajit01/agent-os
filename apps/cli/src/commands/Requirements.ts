import { DaemonClient } from "@agent-os/daemon"
import {
  type ProjectId,
  type RefinementTurn,
  type Requirement,
  type RequirementId,
  RequirementMessageText,
  RequirementText,
  requirementDisplayName,
  requirementNumberText,
  type StructuredRequirement,
  taskNumberText,
} from "@agent-os/domain"
import { Console, Effect, Schema } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"
import { findRequirement } from "./FindByNumber.ts"
import { taskLine } from "./Tasks.ts"

/** The number of the requirement with this ID, or the ID when `requirements` does not have it. */
const numberTextOf = (id: RequirementId, requirements: ReadonlyArray<Requirement>) => {
  const found = requirements.find((requirement) => requirement.id === id)
  return found === undefined ? id : requirementNumberText(found)
}

/** How a requirement links to the one it replaces, or to the one that replaced it. */
const replacementLinks = (r: Requirement, requirements: ReadonlyArray<Requirement>) =>
  [
    ...(r.replaces === undefined ? [] : [`replaces ${numberTextOf(r.replaces, requirements)}`]),
    ...(r.replacedBy === undefined
      ? []
      : [`replaced by ${numberTextOf(r.replacedBy, requirements)}`]),
  ].join(", ")

const line = (r: Requirement, requirements: ReadonlyArray<Requirement>) => {
  const links = replacementLinks(r, requirements)
  return `${requirementNumberText(r)}  ${r.status}  ${requirementDisplayName(r)}${links === "" ? "" : `  (${links})`}`
}

/** The structured form, one item per line. */
const structuredLines = (form: StructuredRequirement) => {
  const items = (title: string, list: ReadonlyArray<string>) =>
    list.length === 0 ? [] : [`${title}:`, ...list.map((i) => `  - ${i}`)]
  return [
    `Goal: ${form.goal}`,
    ...items("Acceptance criteria", form.acceptanceCriteria),
    ...items("Constraints", form.constraints),
    ...items("Out of scope", form.outOfScope),
  ]
}

/** One refinement turn: the agent's reply, and the next step. */
const turnText = (requirement: Requirement, turn: RefinementTurn) => {
  const number = requirementNumberText(requirement)
  return [
    `agent> ${turn.reply}`,
    "",
    turn.structured === undefined && requirement.structured === undefined
      ? `Reply: agent-os req chat ${number} "<text>"`
      : `Structured form stored. Reply: agent-os req chat ${number} "<text>", or lock it: agent-os req lock ${number}`,
  ].join("\n")
}

const chatTurn = (project: ProjectId, requirement: Requirement, text: RequirementMessageText) =>
  Effect.gen(function* () {
    const turn = yield* (yield* DaemonClient).requirementChat(project, requirement.id, text)
    yield* Console.log(turnText(requirement, turn))
  })

const noChat = Flag.Boolean("no-chat").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Only save the draft; do not send the text to the agent (for scripts)."),
)

// agent-os req add "<text>" [--no-chat]
const add = Command.make("add", { text: Argument.String("text"), noChat }, ({ text, noChat }) =>
  withExplain(
    Effect.gen(function* () {
      if (!Schema.is(RequirementText)(text)) return yield* userError("The requirement is empty.")
      const project = yield* currentProject
      const added = yield* (yield* DaemonClient).requirementAdd(project, text)
      yield* Console.log(`Added ${requirementNumberText(added)} (${added.status}).`)
      if (noChat) {
        return yield* Console.log(
          `Refine it with the agent: agent-os req chat ${requirementNumberText(added)} "<text>"`,
        )
      }
      // The draft stays when the turn fails: the user can resume with req chat.
      yield* chatTurn(project, added, text as string as RequirementMessageText).pipe(
        Effect.tapError(() =>
          Console.error(
            `The draft is saved. Try again: agent-os req chat ${requirementNumberText(added)} "<text>"`,
          ),
        ),
      )
    }),
  ),
).pipe(
  Command.withDescription(
    "Add a draft requirement to the project of this folder and send it to the agent.",
  ),
)

// agent-os req change <id> "<what changes>" [--no-chat]
const change = Command.make(
  "change",
  { id: Argument.String("id"), text: Argument.String("text"), noChat },
  ({ id, text, noChat }) =>
    withExplain(
      Effect.gen(function* () {
        if (!Schema.is(RequirementText)(text)) return yield* userError("The change is empty.")
        const project = yield* currentProject
        const old = yield* findRequirement(project, id)
        const oldNumber = requirementNumberText(old)
        const draft = yield* (yield* DaemonClient).requirementChange(project, old.id, text)
        yield* Console.log(
          `Added ${requirementNumberText(draft)} (${draft.status}). It replaces ${oldNumber} when you lock it; until then ${oldNumber} runs on.`,
        )
        if (noChat) {
          return yield* Console.log(
            `Refine it with the agent: agent-os req chat ${requirementNumberText(draft)} "<text>"`,
          )
        }
        yield* chatTurn(project, draft, text as string as RequirementMessageText).pipe(
          Effect.tapError(() =>
            Console.error(
              `The draft is saved. Try again: agent-os req chat ${requirementNumberText(draft)} "<text>"`,
            ),
          ),
        )
      }),
    ),
).pipe(
  Command.withDescription(
    "Change a locked requirement: a new draft that replaces it when you lock the draft.",
  ),
)

// agent-os req cancel <id>
const cancel = Command.make("cancel", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const project = yield* currentProject
      const requirement = yield* findRequirement(project, id)
      const { discarded } = yield* (yield* DaemonClient).requirementCancel(project, requirement.id)
      yield* Console.log(
        `Cancelled ${requirementNumberText(requirement)}. Discarded ${discarded.length} unfinished ${discarded.length === 1 ? "task" : "tasks"}; done tasks stay.`,
      )
    }),
  ),
).pipe(Command.withDescription("Cancel a requirement: its unfinished tasks are discarded."))

// agent-os req chat <id> "<text>"
const chat = Command.make(
  "chat",
  { id: Argument.String("id"), text: Argument.String("text") },
  ({ id, text }) =>
    withExplain(
      Effect.gen(function* () {
        if (!Schema.is(RequirementMessageText)(text))
          return yield* userError("The message is empty.")
        const project = yield* currentProject
        yield* chatTurn(project, yield* findRequirement(project, id), text)
      }),
    ),
).pipe(Command.withDescription("Send one message to the agent about a draft requirement."))

// agent-os req log <id>
const log = Command.make("log", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const project = yield* currentProject
      const requirement = yield* findRequirement(project, id)
      const messages = yield* (yield* DaemonClient).requirementMessages(project, requirement.id)
      if (messages.length === 0) {
        return yield* Console.log(
          `No messages yet. Start: agent-os req chat ${requirementNumberText(requirement)} "<text>"`,
        )
      }
      yield* Console.log(
        messages.map((m) => `${m.role === "user" ? "you" : "agent"}> ${m.text}`).join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("Show the chat with the agent about a requirement."))

// agent-os req lock <id>
const lock = Command.make("lock", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const project = yield* currentProject
      const draft = yield* findRequirement(project, id)
      const client = yield* DaemonClient
      const locked = yield* client.requirementLock(project, draft.id)
      const requirements = yield* client.requirementList(project)
      const number = requirementNumberText(locked)
      yield* Console.log(
        [
          `Locked ${number}. It never changes now. For a change: agent-os req change ${number} "<what changes>"`,
          ...(locked.replaces === undefined
            ? []
            : [
                `It replaces ${numberTextOf(locked.replaces, requirements)}: its unfinished tasks are discarded.`,
              ]),
          `Plan it: agent-os req plan ${number}`,
        ].join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("Lock a draft requirement that has a structured form."))

// agent-os req plan <id>
const plan = Command.make("plan", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const project = yield* currentProject
      const requirement = yield* findRequirement(project, id)
      yield* Console.error("The agent is planning. This can take some minutes.")
      const client = yield* DaemonClient
      const tasks = yield* client.requirementPlan(project, requirement.id)
      const projectTasks = yield* client.taskList(project)
      yield* Console.log(
        [
          `Planned ${requirementNumberText(requirement)}: ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}.`,
          ...tasks.map((task) => taskLine(task, projectTasks)),
          "",
          "See all tasks: agent-os tasks",
        ].join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("Let the agent plan a locked requirement into tasks."))

const list = Effect.gen(function* () {
  const project = yield* currentProject
  const all = yield* (yield* DaemonClient).requirementList(project)
  if (all.length === 0) {
    return yield* Console.log('No requirements. Add one: agent-os req add "<text>"')
  }
  yield* Console.log(all.map((requirement) => line(requirement, all)).join("\n"))
})

// agent-os req list
const listCommand = Command.make("list", {}, () => withExplain(list)).pipe(
  Command.withDescription("List the requirements of the project of this folder."),
)

// agent-os req show <id>
const show = Command.make("show", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const project = yield* currentProject
      const client = yield* DaemonClient
      const d = yield* client.requirementGet(project, (yield* findRequirement(project, id)).id)
      const r = d.requirement
      const links = replacementLinks(r, yield* client.requirementList(project))
      yield* Console.log(
        [
          `${requirementNumberText(r)} (${r.status})`,
          ...(links === "" ? [] : [links]),
          ...(r.name === undefined ? [] : [`Name: ${r.name}`]),
          r.text,
          ...(r.structured === undefined ? [] : structuredLines(r.structured)),
          `Progress: ${d.progress.done} of ${d.progress.total} tasks done`,
          ...(d.openDiscussions.length === 0
            ? []
            : ["Open questions:", ...d.openDiscussions.map((q) => `  ${q.id}  ${q.question}`)]),
          ...(d.tasks.length === 0
            ? []
            : [
                "Tasks:",
                ...d.tasks.map(
                  (t) =>
                    `  ${taskNumberText(t)}  ${t.status}  ${t.spec.title}${t.pr === undefined ? "" : `  ${t.pr.url}`}`,
                ),
              ]),
        ].join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("Show a requirement: status, progress, questions and tasks."))

// agent-os req: the list
export const req = Command.make("req", {}, () => withExplain(list)).pipe(
  Command.withDescription(
    "Add, refine, lock, plan, change, cancel, list and show the requirements of this project.",
  ),
  Command.withSubcommands([add, chat, log, lock, plan, change, cancel, listCommand, show]),
)
