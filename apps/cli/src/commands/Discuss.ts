import { DaemonClient } from "@agent-os/daemon"
import { DiscussionAnswer, DiscussionId, requirementNumberText } from "@agent-os/domain"
import { Console, Effect, Schema } from "effect"
import { Argument, Command } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

const list = Effect.gen(function* () {
  const project = yield* currentProject
  const client = yield* DaemonClient
  const open = yield* client.discussionList(project)
  if (open.length === 0) return yield* Console.log("No open questions.")
  const numberByRequirement = new Map(
    (yield* client.requirementList(project)).map((r) => [r.id, requirementNumberText(r)]),
  )
  yield* Console.log(
    [
      ...open.map(
        (q) =>
          `${q.id}  (${numberByRequirement.get(q.requirementId) ?? q.requirementId})  ${q.question}`,
      ),
      'Answer one: agent-os discuss answer <id> "<text>"',
    ].join("\n"),
  )
})

// agent-os discuss answer <id> "<text>"
const answer = Command.make(
  "answer",
  { id: Argument.String("id"), text: Argument.String("text") },
  ({ id, text }) =>
    withExplain(
      Effect.gen(function* () {
        if (!Schema.is(DiscussionId)(id)) return yield* userError(`Not a question ID: ${id}`)
        if (!Schema.is(DiscussionAnswer)(text)) return yield* userError("The answer is empty.")
        const project = yield* currentProject
        const done = yield* (yield* DaemonClient).discussionAnswer(project, id, text)
        yield* Console.log(`Answered ${done.id}.`)
      }),
    ),
).pipe(Command.withDescription("Answer an open question."))

// agent-os discuss: the open questions
export const discuss = Command.make("discuss", {}, () => withExplain(list)).pipe(
  Command.withDescription("List the open questions of this project, or answer one."),
  Command.withSubcommands([answer]),
)
