import type { SetupWork } from "@agent-os/domain"
import { type Duration, Effect, Layer, Schedule } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { ToolProbe } from "../../lifecycle/index.ts"
import { GitInstaller, GitNotInstalled } from "../GitInstaller.ts"
import { type ComputerSystem, systemOfThisComputer } from "./computerSystem.ts"
import { runSetupCommand } from "./runSetupCommand.ts"

export interface GitInstallerOptions {
  /** Default: the system of this computer. */
  readonly system?: ComputerSystem
  /** Opens Apple's installer. Default: `/usr/bin/xcode-select`. */
  readonly xcodeSelect?: string
  /** Time between two looks for git while the user finishes Apple's installer. Default: 2 seconds. */
  readonly timeBetweenChecks?: Duration.Input
  /** How long the user has to finish Apple's installer. Default: 1 hour. */
  readonly timeToFinish?: Duration.Input
}

const FINISH_THE_INSTALLER: SetupWork = {
  _tag: "WaitingForUser",
  action: "FinishTheGitInstaller",
}

/** `GitInstaller` with `ToolProbe` and Apple's `xcode-select`. */
export const makeGitInstaller = (options: GitInstallerOptions = {}) =>
  Layer.effect(
    GitInstaller,
    Effect.gen(function* () {
      const tools = yield* ToolProbe
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const canInstall = (options.system ?? systemOfThisComputer()) === "macOS"
      const xcodeSelect = options.xcodeSelect ?? "/usr/bin/xcode-select"

      const gitIsInstalled = Effect.map(tools.find("git"), (git) => git.version !== undefined)

      // Its exit code says nothing here: it also fails when the installer window is open already.
      const openAppleInstaller = runSetupCommand(spawner, {
        file: xcodeSelect,
        args: ["--install"],
      })

      const waitUntilGitIsInstalled = gitIsInstalled.pipe(
        Effect.repeat({
          until: (isInstalled) => isInstalled,
          schedule: Schedule.spaced(options.timeBetweenChecks ?? "2 seconds"),
        }),
        Effect.timeoutOrElse({
          duration: options.timeToFinish ?? "1 hour",
          orElse: () =>
            Effect.fail(new GitNotInstalled({ reason: "Apple's installer did not finish." })),
        }),
        Effect.asVoid,
      )

      return GitInstaller.of({
        state: Effect.map(gitIsInstalled, (isInstalled) =>
          isInstalled ? { _tag: "Ready" } : { _tag: "Missing", canInstall },
        ),
        install: (showWork) =>
          Effect.gen(function* () {
            if (yield* gitIsInstalled) return
            if (!canInstall) {
              return yield* new GitNotInstalled({
                reason: "Install git with the package manager of this computer.",
              })
            }
            yield* openAppleInstaller
            yield* showWork(FINISH_THE_INSTALLER)
            yield* waitUntilGitIsInstalled
          }),
      })
    }),
  )

export const GitInstallerLive = makeGitInstaller()
