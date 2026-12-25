import {
  AgentAdaptersBun,
  DaemonClientUnixSocket,
  DeviceGuardLive,
  EmbeddedGuiFiles,
  GuiLauncherLive,
  HomeLive,
  makeBrowserOpenerSystemCommand,
  makeDaemonProcessLive,
  SetupDaemonFolderLive,
  selfCommand,
  ToolProbeLive,
  VERSION,
} from "@agent-os/daemon"
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import { agentOs } from "./Root.ts"

/**
 * The services the commands use. Nothing here writes to home: only `setup` (through the
 * device guard) and the daemon itself do. `open` writes only in the private setup daemon folder.
 */
const CliLive = Layer.mergeAll(DaemonClientUnixSocket, GuiLauncherLive, ToolProbeLive).pipe(
  Layer.provideMerge(makeDaemonProcessLive({ command: selfCommand(["daemon", "run"]) })),
  Layer.provideMerge(makeBrowserOpenerSystemCommand()),
  Layer.provideMerge(SetupDaemonFolderLive),
  Layer.provideMerge(AgentAdaptersBun),
  Layer.provideMerge(DeviceGuardLive),
  Layer.provideMerge(HomeLive),
  Layer.provideMerge(BunServices.layer),
)

/**
 * Runs the `agent-os` command. `pathInBinaryOf` is given by the entry of a binary with the GUI
 * files inside it (`scripts/buildBinary.ts`): the daemon of that binary serves them.
 */
export const runAgentOs = (pathInBinaryOf?: Readonly<Record<string, string>>) =>
  Command.run(agentOs, { version: VERSION }).pipe(
    Effect.provide(
      Layer.merge(
        CliLive,
        pathInBinaryOf === undefined
          ? Layer.empty
          : Layer.succeed(EmbeddedGuiFiles, { pathInBinaryOf }),
      ),
    ),
    BunRuntime.runMain,
  )
