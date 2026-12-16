import { DaemonClient } from "@agent-os/daemon"
import { ProjectId } from "@agent-os/domain"
import { Console, Effect, Schema } from "effect"
import { Argument, Command } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"
import { projectLines } from "./Init.ts"

const list = Effect.gen(function* () {
  const all = yield* (yield* DaemonClient).projectList
  if (all.length === 0) return yield* Console.log("No projects. In a git repo, run: agent-os init")
  yield* Console.log(all.map((p) => projectLines(p).join("\n")).join("\n\n"))
})

// agent-os projects list
const listCommand = Command.make("list", {}, () => withExplain(list)).pipe(
  Command.withDescription("List the projects on this device."),
)

// agent-os projects forget <id>
const forget = Command.make("forget", { id: Argument.String("id") }, ({ id }) =>
  withExplain(
    Effect.gen(function* () {
      if (!Schema.is(ProjectId)(id)) return yield* userError(`Not a project ID: ${id}`)
      yield* (yield* DaemonClient).projectForget(id)
      yield* Console.log(
        "Forgotten on this device, with its requirements, tasks and history. The repo, its agent-os remote and the forge repo are not changed. To add it again: agent-os init --forge-repo <name>.",
      )
    }),
  ),
).pipe(Command.withDescription("Drop a project from this device. Changes nothing in the repo."))

// agent-os projects: the list
export const projects = Command.make("projects", {}, () => withExplain(list)).pipe(
  Command.withDescription("List the projects on this device, or forget one."),
  Command.withSubcommands([listCommand, forget]),
)
