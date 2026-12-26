import { expect, mock, test } from "bun:test"
import { ApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { createRoot } from "solid-js"

const forgeSetupFailure = new ApiError({
  code: "DockerUnavailable",
  message: "Cannot connect to the Docker daemon",
})
mock.module("@/lib/daemon-client.ts", () => ({
  useDaemonClient: () => ({ "forge.setup": () => Effect.fail(forgeSetupFailure) }),
  askDaemon: <A, E>(call: Effect.Effect<A, E>) => Effect.runPromise(call),
}))

test("forge.setup failing with DockerUnavailable waits for Docker to run", async () => {
  const { createSetupChange } = await import("./setup-change.ts")
  const change = createRoot(() => createSetupChange())
  change.connectForge({ _tag: "Managed" })
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(change.changeState()._tag).toBe("WaitingForDockerToRun")
})
