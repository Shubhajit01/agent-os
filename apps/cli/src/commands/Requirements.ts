import { DaemonClient } from "@agent-os/daemon"
import {
  type ProjectId,
  type RefinementTurn,
  type Requirement,
  RequirementId,
  RequirementMessageText,
  RequirementText,
  requirementDisplayName,
  type StructuredRequirement,
} from "@agent-os/domain"
import { Console, Effect, Schema } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"
import { taskLine } from "./Tasks.ts"

/** How a requirement links to the one it replaces, or to the one that replaced it. */
const replacementLinks = (r: Requirement) =>
  [
    ...(r.replaces === undefined ? [] : [`replaces ${r.replaces}`]),
    ...(r.replacedBy === undefined ? [] : [`replaced by ${r.replacedBy}`]),
  ].join(", ")

const line = (r: Requirement) => {
  const links = replacementLinks(r)
  return `${r.id}  ${r.status}  v${r.version}  ${requirementDisplayName(r)}${links === "" ? "" : `  (${links})`}`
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
const turnText = (id: RequirementId, turn: RefinementTurn) =>
  [
    `agent> ${turn.reply}`,
    "",
    turn.structured === undefined
      ? `Reply: agent-os req chat ${id} "<text>"`
      : `Structured form stored. Reply: agent-os req chat ${id} "<text>", or lock it: agent-os req lock ${id}`,
  ].join("\n")

const chatTurn = (project: ProjectId, id: RequirementId, text: RequirementMessageText) =>
  Effect.gen(function* () {
    const turn = yield* (yield* DaemonClient).requirementChat(project, id, text)
    yield* Console.log(turnText(id, turn))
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
      yield* Console.log(`Added ${added.id} (${added.status}).`)
      if (noChat) {
        return yield* Console.log(
          `Refine it with the agent: agent-os req chat ${added.id} "<text>"`,
        )
      }
      // The draft stays when the turn fails: the user can resume with req chat.
      yield* chatTurn(project, added.id, text as string as RequirementMessageText).pipe(
        Effect.tapError(() =>
          Console.error(`The draft is saved. Try again: agent-os req chat ${added.id} "<text>"`),
        ),
      )
    }),
  ),
).pipe(
  Command.withDescription(
    "Add a draft requirement to the project of this folder and send it to the agent.",
  ),
)

const requirementId = (id: string) =>
  Schema.is(RequirementId)(id)
    ? Effect.succeed(id)
    : Effect.fail(userError(`Not a requirement ID: ${id}`))

// agent-os req change <id> "<what changes>" [--no-chat]
const change = Command.make(
  "change",
  { id: Argument.String("id"), text: Argument.String("text"), noChat },
  ({ id, text, noChat }) =>
    withExplain(
      Effect.gen(function* () {
        const old = yield* requirementId(id)
        if (!Schema.is(RequirementText)(text)) return yield* userError("The change is empty.")
        const project = yield* currentProject
        const draft = yield* (yield* DaemonClient).requirementChange(project, old, text)
        yield* Console.log(
          `Added ${draft.id} (${draft.status}). It replaces ${old} when you lock it; until then ${old} runs on.`,
        )
        if (noChat) {
          return yield* Console.log(
            `Refine it with the agent: agent-os req chat ${draft.id} "<text>"`,
          )
        }
        yield* chatTurn(project, draft.id, text as string as RequirementMessageText).pipe(
          Effect.tapError(() =>
            Console.error(`The draft is saved. Try again: agent-os req chat ${draft.id} "<text>"`),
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
      const valid = yield* requirementId(id)
      const { discarded } = yield* (yield* DaemonClient).requirementCancel(
        yield* currentProject,
        valid,
      )
      yield* Console.log(
        `Cancelled ${valid}. Discarded ${discarded.length} unfinished ${discarded.length === 1 ? "task" : "tasks"}; done tasks stay.`,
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
        const valid = yield* requirementId(id)
        if (!Schema.is(RequirementMessageText)(text))
          return yield* userError("The message is empty.")
        yield* chatTurn(yield* currentProject, valid, text)
      }),
    ),
).pipe(Command.withDescription("Send one message to the agent about a draft requirement."))

// agent-os req log <id>
const log = Command.make("log", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const valid = yield* requirementId(id)
      const messages = yield* (yield* DaemonClient).requirementMessages(
        yield* currentProject,
        valid,
      )
      if (messages.length === 0) {
        return yield* Console.log(`No messages yet. Start: agent-os req chat ${valid} "<text>"`)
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
      const valid = yield* requirementId(id)
      const locked = yield* (yield* DaemonClient).requirementLock(yield* currentProject, valid)
      yield* Console.log(
        [
          `Locked ${locked.id}. It never changes now. For a change: agent-os req change ${locked.id} "<what changes>"`,
          ...(locked.replaces === undefined
            ? []
            : [`It replaces ${locked.replaces}: its unfinished tasks are discarded.`]),
          `Plan it: agent-os req plan ${locked.id}`,
        ].join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("Lock a draft requirement that has a structured form."))

// agent-os req plan <id>
const plan = Command.make("plan", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const valid = yield* requirementId(id)
      yield* Console.error("The agent is planning. This can take some minutes.")
      const tasks = yield* (yield* DaemonClient).requirementPlan(yield* currentProject, valid)
      yield* Console.log(
        [
          `Planned ${valid}: ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}.`,
          ...tasks.map(taskLine),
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
  yield* Console.log(all.map(line).join("\n"))
})

// agent-os req list
const listCommand = Command.make("list", {}, () => withExplain(list)).pipe(
  Command.withDescription("List the requirements of the project of this folder."),
)

// agent-os req show <id>
const show = Command.make("show", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      const valid = yield* requirementId(id)
      const project = yield* currentProject
      const d = yield* (yield* DaemonClient).requirementGet(project, valid)
      const r = d.requirement
      yield* Console.log(
        [
          `${r.id} (${r.status}, version ${r.version})`,
          ...(replacementLinks(r) === "" ? [] : [replacementLinks(r)]),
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
                    `  ${t.id}  ${t.status}  ${t.spec.title}${t.pr === undefined ? "" : `  ${t.pr.url}`}`,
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
