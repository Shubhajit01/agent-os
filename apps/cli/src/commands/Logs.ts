import { DaemonClient } from "@agent-os/daemon"
import { TaskId } from "@agent-os/domain"
import type { RunLogLine } from "@agent-os/protocol"
import { Console, DateTime, Effect, Option, Schema, Stream } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

/** One log line: the time, the kind of update, its text. */
export const logLineText = (line: typeof RunLogLine.Type) =>
  `${DateTime.formatIso(line.at).slice(11, 19)}  ${line.kind}  ${line.text}`

const attempt = Flag.Int("attempt").pipe(
  Flag.withAlias("a"),
  Flag.optional,
  Flag.withDescription("The attempt to show. Default: the last one."),
)

// agent-os logs <task> [-a <n>]
export const logs = Command.make(
  "logs",
  { task: Argument.String("task"), attempt },
  ({ task, attempt }) =>
    withExplain(
      Effect.gen(function* () {
        if (!Schema.is(TaskId)(task)) return yield* userError(`Not a task ID: ${task}`)
        if (Option.isSome(attempt) && attempt.value < 1)
          return yield* userError("The attempt is 1 or more.")
        const project = yield* currentProject
        let printedLineCount = 0
        yield* (yield* DaemonClient).taskLogs(project, task, Option.getOrUndefined(attempt)).pipe(
          Stream.runForEach((line) => {
            printedLineCount += 1
            return Console.log(logLineText(line))
          }),
        )
        if (printedLineCount === 0)
          yield* Console.log("No run log for this task yet. See: agent-os tasks")
      }),
    ),
).pipe(
  Command.withDescription(
    "Show what the agent did in a task's attempt: past lines, then live lines until it ends.",
  ),
)
