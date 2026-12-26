import { describe, expect, test } from "bun:test"
import { DaemonClient, DaemonProcess, HomeAt, VERSION } from "@agent-os/daemon"
import type { DaemonStatus } from "@agent-os/protocol"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { restartDaemonOfOtherVersion } from "./Daemon.ts"

/** Runs the version check against a fake daemon of `daemonVersion`; gives the calls it saw. */
const checkAgainstDaemonOf = async (daemonVersion: string | undefined) => {
  const calls: Array<string> = []
  const client = {
    isRunning: Effect.succeed(daemonVersion !== undefined),
    status: Effect.sync(() => {
      calls.push("status")
      return { version: daemonVersion } as DaemonStatus
    }),
    shutdown: Effect.sync(() => void calls.push("shutdown")),
  } as unknown as DaemonClient["Service"]
  const process = {
    start: Effect.sync(() => {
      calls.push("start")
      return { pid: 7, alreadyRunning: false }
    }),
    startWithGuiHandover: () => Effect.die("not used"),
    startSetupDaemon: Effect.die("not used"),
  }
  await Effect.runPromise(
    restartDaemonOfOtherVersion.pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(DaemonClient, client),
          Layer.succeed(DaemonProcess, process),
          HomeAt("/tmp/agent-os-version-check"),
        ).pipe(Layer.provideMerge(BunServices.layer)),
      ),
    ),
  )
  return calls
}

describe("restartDaemonOfOtherVersion", () => {
  test("a daemon of another version stops and starts again", async () => {
    expect(await checkAgainstDaemonOf(`${VERSION}-older`)).toEqual(["status", "shutdown", "start"])
  })

  test("a daemon of this version, or no daemon, is left as it is", async () => {
    expect(await checkAgainstDaemonOf(VERSION)).toEqual(["status"])
    expect(await checkAgainstDaemonOf(undefined)).toEqual([])
  })
})
