#!/usr/bin/env bun
import {
  DaemonClientUnixSocket,
  DeviceGuardLive,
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
  Layer.provideMerge(DeviceGuardLive),
  Layer.provideMerge(HomeLive),
  Layer.provideMerge(BunServices.layer),
)

Command.run(agentOs, { version: VERSION }).pipe(Effect.provide(CliLive), BunRuntime.runMain)
