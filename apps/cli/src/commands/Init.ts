import { DaemonClient } from "@agent-os/daemon"
import type { ProjectSummary } from "@agent-os/protocol"
import { Console, Effect, Option, Path, Stdio } from "effect"
import { Command, Flag, Prompt } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"

/** How many times init asks for a new name before it stops. */
const MAX_TRIES = 5

/** The lines that `init` and `projects` show for one project. */
export const projectLines = (p: typeof ProjectSummary.Type): Array<string> => [
  `project  ${p.id} ${p.name}${p.status === "missing" ? " (MISSING: the repo was moved or deleted)" : ""}`,
  `path     ${p.path}`,
  ...(p.forge === undefined
    ? []
    : [
        `forge    ${p.forge.provider} ${p.forge.repo}, branch ${p.forge.branch}${p.forge.pushed ? "" : " (not pushed yet: run agent-os init again)"}`,
        ...(p.forge.webUrl === undefined ? [] : [`web      ${p.forge.webUrl}`]),
      ]),
]

const name = Flag.String("name").pipe(
  Flag.optional,
  Flag.withDescription("Project and forge repo name. Default: the repo folder name."),
)

const forgeRepo = Flag.String("forge-repo").pipe(
  Flag.optional,
  Flag.withDescription("Use this existing forge repo (of the forge user). Never force-pushed."),
)

const yes = Flag.Boolean("yes").pipe(
  Flag.withDefault(false),
  Flag.withDescription("For scripts: if the name is taken, take the suggested free name."),
)

// agent-os init [--name <name>] [--forge-repo <name>] [--yes]
export const init = Command.make("init", { name, forgeRepo, yes }, (flags) =>
  withExplain(
    Effect.gen(function* () {
      const client = yield* DaemonClient
      const path = (yield* Path.Path).resolve(".")
      const terminal = yield* (yield* Stdio.Stdio).stdinIsTerminal
      let chosen = Option.getOrUndefined(flags.name)
      const repo = Option.getOrUndefined(flags.forgeRepo)

      for (let tries = 0; tries < MAX_TRIES; tries++) {
        const result = yield* client
          .projectInit({
            path,
            ...(chosen === undefined ? {} : { name: chosen }),
            ...(repo === undefined ? {} : { forgeRepo: repo }),
          })
          .pipe(Effect.result)
        if (result._tag === "Success") {
          yield* Console.log(
            [
              ...projectLines(result.success),
              "Ready. Next: connect an agent (agent-os agent add claude).",
            ].join("\n"),
          )
          return
        }
        const e = result.failure
        if (e._tag !== "ForgeRepoNameTaken") return yield* e
        if (flags.yes) {
          yield* Console.log(`Forge repo ${e.repo} exists. Using ${e.suggested}.`)
          chosen = e.suggested
        } else if (terminal) {
          chosen = (yield* Prompt.run(
            Prompt.String({
              message: `Forge repo ${e.repo} exists (${e.webUrl}). Name for the new repo:`,
              default: e.suggested,
            }),
          )).trim()
          if (chosen === "") chosen = e.suggested
        } else {
          return yield* userError(
            [
              `Forge repo ${e.repo} exists (${e.webUrl}). Nothing was changed.`,
              `Run one of:`,
              `  agent-os init --name ${e.suggested}`,
              `  agent-os init --yes            (takes ${e.suggested})`,
              `  agent-os init --forge-repo ${e.repo.split("/").at(-1)}   (uses the existing repo)`,
            ].join("\n"),
          )
        }
      }
      return yield* userError("Every name was taken. Run again with --name <name>.")
    }),
  ),
).pipe(
  Command.withDescription(
    "Make this git repo an Agent OS project: a forge repo, the agent-os remote, and a push of the current branch.",
  ),
)
