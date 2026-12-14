import { DaemonClient } from "@agent-os/daemon"
import { Console, DateTime, Effect } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"
import { forgeLines } from "./Forge.ts"

// agent-os status
export const status = Command.make("status", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const client = yield* DaemonClient
      const s = yield* client.status
      yield* Console.log(
        [
          `daemon   running, pid ${s.pid}, version ${s.version}`,
          `since    ${DateTime.formatIso(s.startedAt)}`,
          `device   ${s.deviceName} (${s.deviceId})`,
          `home     ${s.home}`,
        ].join("\n"),
      )
      // The forge part never fails the command: a problem is a line.
      const forgeStatus = yield* client.forgeStatus.pipe(Effect.result)
      if (forgeStatus._tag === "Success") {
        yield* Console.log(forgeLines(forgeStatus.success).join("\n"))
      } else if (
        forgeStatus.failure._tag === "ApiError" &&
        forgeStatus.failure.code === "ForgeNotConnected"
      ) {
        yield* Console.log("forge    not connected: run agent-os forge setup")
      } else {
        yield* Console.log(`forge    unknown: ${forgeStatus.failure.message}`)
      }
    }),
  ),
).pipe(Command.withDescription("Show the daemon, this device and its forge."))
