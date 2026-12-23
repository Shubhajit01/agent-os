import {
  DaemonClient,
  DeviceGuard,
  ForgeConnectionStoreLive,
  GitCli,
  Home,
  HomeNotOurs,
  ManagedForgeContainerLive,
  ProjectRegistrySqlite,
  StateDatabaseSqlite,
  Uninstaller,
  UninstallerLive,
  type UninstallReport,
} from "@agent-os/daemon"
import { Console, Effect, Layer, Stdio } from "effect"
import { Command, Flag, Prompt } from "effect/cli"
import { userError, withExplain } from "../output/Explain.ts"

/** The word the user types to confirm. */
const CONFIRM_WORD = "uninstall"

const removeForge = Flag.Boolean("remove-forge").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Also delete the forge data: the code and PRs in the managed forge."),
)

const yes = Flag.Boolean("yes").pipe(
  Flag.withAlias("y"),
  Flag.withDefault(false),
  Flag.withDescription("Do not ask; for scripts."),
)

const UninstallerOnThisDevice = UninstallerLive.pipe(
  Layer.provide(
    Layer.mergeAll(
      ProjectRegistrySqlite,
      GitCli,
      ForgeConnectionStoreLive,
      ManagedForgeContainerLive,
    ),
  ),
  Layer.provide(StateDatabaseSqlite),
)

/** What will go, in the words of the confirmation. */
const whatGoes = (root: string, removeForgeData: boolean) =>
  [
    "Agent OS will remove:",
    "- the daemon (it stops; running tasks stop),",
    '- the git remote "agent-os" in each project clone (your branches stay),',
    "- the forge token in the OS keychain, and the forge container in Docker,",
    removeForgeData
      ? `- ${root}, with the forge data: the code and PRs in the forge are lost.`
      : `- ${root}, except ${root}/forge, which keeps the forge data (code and PRs).`,
  ].join("\n")

const askToConfirm = (root: string, removeForgeData: boolean) =>
  Effect.gen(function* () {
    if (!(yield* (yield* Stdio.Stdio).stdinIsTerminal)) {
      return yield* userError("No terminal to ask in. Run: agent-os uninstall --yes")
    }
    yield* Console.log(whatGoes(root, removeForgeData))
    const answer = yield* Prompt.run(
      Prompt.String({ message: `Type "${CONFIRM_WORD}" to go on, or anything else to stop` }),
    )
    return answer.trim() === CONFIRM_WORD
  })

const stopDaemonIfRunning = Effect.gen(function* () {
  const client = yield* DaemonClient
  if (yield* client.isRunning) yield* client.shutdown
})

const showReport = (report: UninstallReport) =>
  Effect.gen(function* () {
    for (const repo of report.cleanedRepos) yield* Console.log(`Removed the git remote in ${repo}.`)
    for (const problem of report.problems) yield* Console.log(`Not done: ${problem}`)
    if (report.forgeDataKeptIn !== undefined) {
      yield* Console.log(
        `The forge data stays in ${report.forgeDataKeptIn}. Delete it yourself if you do not need it. To use it again: agent-os setup (agree to use the folder), then agent-os forge setup.`,
      )
    }
    yield* Console.log(
      report.problems.length === 0
        ? "Agent OS is removed from this device."
        : "Agent OS is removed from this device, except the steps above that were not done.",
    )
  })

// agent-os uninstall [--remove-forge] [--yes]
export const uninstall = Command.make(
  "uninstall",
  { removeForge, yes },
  ({ removeForge: removeForgeData, yes }) =>
    withExplain(
      Effect.gen(function* () {
        const home = yield* Home
        const homeState = yield* (yield* DeviceGuard).state
        if (homeState === "missing") {
          return yield* Console.log(`Agent OS is not set up in ${home.root}. Nothing to remove.`)
        }
        if (homeState === "foreign") return yield* new HomeNotOurs({ root: home.root })
        if (!yes && !(yield* askToConfirm(home.root, removeForgeData))) {
          return yield* Console.log("Nothing changed.")
        }
        yield* stopDaemonIfRunning
        const report = yield* Effect.flatMap(Uninstaller, (uninstaller) =>
          uninstaller.uninstall({ removeForgeData }),
        ).pipe(Effect.provide(UninstallerOnThisDevice))
        yield* showReport(report)
      }),
    ),
).pipe(Command.withDescription("Remove Agent OS from this device (asks first)."))
