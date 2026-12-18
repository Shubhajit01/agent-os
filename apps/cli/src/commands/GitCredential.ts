import { DaemonClient } from "@agent-os/daemon"
import { ProjectId, TaskId } from "@agent-os/domain"
import { Console, Effect, Redacted, Schema, Stdio, Stream } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"

/** The `key=value` lines that git writes to a credential helper's stdin. */
export const credentialRequest = (text: string): ReadonlyMap<string, string> =>
  new Map(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  )

// agent-os git-credential --project <id> --task <id> <get|store|erase>
export const gitCredential = Command.make(
  "git-credential",
  {
    project: Flag.String("project"),
    task: Flag.String("task"),
    operation: Argument.String("operation"),
  },
  ({ project, task, operation }) =>
    withExplain(
      Effect.gen(function* () {
        if (!Schema.is(ProjectId)(project)) return yield* userError(`Not a project ID: ${project}`)
        if (!Schema.is(TaskId)(task)) return yield* userError(`Not a task ID: ${task}`)
        // Git also calls `store` and `erase`. The daemon keeps the token: nothing to do.
        if (operation !== "get") return
        const stdio = yield* Stdio.Stdio
        const request = credentialRequest(
          yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString),
        )
        const host = request.get("host")
        if (host === undefined) return yield* userError("git gave no host.")
        const auth = yield* (yield* DaemonClient).gitCredential(project, task, host)
        // The answer goes only to git, on stdout.
        yield* Console.log(`username=${auth.username}\npassword=${Redacted.value(auth.password)}\n`)
      }),
    ),
).pipe(
  Command.withDescription(
    "For git only: forge access for the work tree of a running task. Agent OS sets it up.",
  ),
)
