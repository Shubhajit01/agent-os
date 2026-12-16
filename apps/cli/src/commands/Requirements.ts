import { DaemonClient } from "@agent-os/daemon"
import { type Requirement, RequirementId, RequirementText } from "@agent-os/domain"
import { Console, Effect, Schema } from "effect"
import { Argument, Command } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

const line = (r: Requirement) => `${r.id}  ${r.status}  v${r.version}  ${r.text}`

// agent-os req add "<text>"
const add = Command.make("add", { text: Argument.String("text") }, ({ text }) =>
  withExplain(
    Effect.gen(function* () {
      if (!Schema.is(RequirementText)(text)) return yield* userError("The requirement is empty.")
      const project = yield* currentProject
      const added = yield* (yield* DaemonClient).requirementAdd(project, text)
      yield* Console.log(`Added ${added.id} (${added.status}).`)
    }),
  ),
).pipe(Command.withDescription("Add a requirement to the project of this folder."))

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
      if (!Schema.is(RequirementId)(id)) return yield* userError(`Not a requirement ID: ${id}`)
      const project = yield* currentProject
      const d = yield* (yield* DaemonClient).requirementGet(project, id)
      const r = d.requirement
      yield* Console.log(
        [
          `${r.id} (${r.status}, version ${r.version})`,
          r.text,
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
  Command.withDescription("Add, list and show the requirements of this project."),
  Command.withSubcommands([add, listCommand, show]),
)
