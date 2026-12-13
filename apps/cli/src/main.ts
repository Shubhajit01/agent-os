#!/usr/bin/env bun
import {
  DaemonClientUnixSocket,
  DeviceGuardLive,
  HomeLive,
  makeDaemonProcessLive,
  selfCommand,
  ToolProbeLive,
  VERSION,
} from "@agent-os/daemon"
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import { agentOs } from "./Commands.ts"

/**
 * The services the commands use. Nothing here writes to home: only `setup` (through the
 * device guard) and the daemon itself do.
 */
const CliLive = Layer.mergeAll(
  DaemonClientUnixSocket,
  makeDaemonProcessLive({ command: selfCommand(["daemon", "run"]) }),
  ToolProbeLive,
).pipe(
  Layer.provideMerge(DeviceGuardLive),
  Layer.provideMerge(HomeLive),
  Layer.provideMerge(BunServices.layer),
)

Command.run(agentOs, { version: VERSION }).pipe(Effect.provide(CliLive), BunRuntime.runMain)
