import { describe, expect, test } from "bun:test"
import { ForgeRpcs } from "@agent-os/protocol"
import { Effect, Layer, Option } from "effect"
import { RpcTest } from "effect/rpc"
import {
  DockerUnavailable,
  ForgeAlreadyConnected,
  ForgeAuthFailed,
  ForgeConnectionStoreError,
  ForgeNotConnected,
  ForgeUnreachable,
  LocalForgeContainerError,
} from "./Errors.ts"
import { type ForgeConnectError, ForgeConnector } from "./ForgeConnector.ts"
import { ForgeHandlersLive } from "./ForgeHandlers.ts"

/** The ApiError that `forge.setup` gives for a connector error. */
const apiErrorOf = (error: ForgeConnectError | ForgeNotConnected) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcTest.makeClient(ForgeRpcs)
      return yield* Effect.flip(
        client["forge.setup"]({ provider: "gitea", target: { _tag: "Managed" } }),
      )
    }).pipe(
      Effect.scoped,
      Effect.provide(
        ForgeHandlersLive.pipe(
          Layer.provide(
            Layer.succeed(ForgeConnector, {
              connect: () => Effect.fail(error as ForgeConnectError),
              status: Effect.fail(new ForgeNotConnected()),
              disconnect: Effect.fail(new ForgeNotConnected()),
              ensureOnStart: Effect.succeed(Option.none()),
            }),
          ),
        ),
      ),
    ),
  )

// Every error a forge handler can give, and the exact text the CLI gets. A `step` comes before
// the reason; fields with no reason show their values only.
describe("forge handlers: the message of each error", () => {
  test.each([
    [new ForgeAlreadyConnected({ url: "http://127.0.0.1:3330" }), "http://127.0.0.1:3330"],
    [new ForgeNotConnected(), "ForgeNotConnected"],
    [new DockerUnavailable({ reason: "docker is not running" }), "docker is not running"],
    [new LocalForgeContainerError({ step: "pull", reason: "no network" }), "pull: no network"],
    [new ForgeUnreachable({ url: "http://x", reason: "refused" }), "refused"],
    [new ForgeAuthFailed({ url: "http://x", reason: "401" }), "401"],
    [new ForgeConnectionStoreError({ reason: "token missing" }), "token missing"],
  ] as const)("%o", async (error, message) => {
    expect(await apiErrorOf(error)).toMatchObject({ _tag: "ApiError", code: error._tag, message })
  })
})
