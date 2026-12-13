import { describe, expect, test } from "bun:test"
import { ApiError, ForgeRpcs } from "@agent-os/protocol"
import { Effect, Layer, Option, Redacted } from "effect"
import { type RpcClient, RpcTest } from "effect/rpc"
import { ForgeHandlersLive } from "../../src/api/ForgeHandlers.ts"
import {
  ForgeAlreadyConnected,
  ForgeAuthFailed,
  ForgeNotConnected,
} from "../../src/forge/Errors.ts"
import { ForgeConnector } from "../../src/forge/ForgeConnector.ts"

const TOKEN = "0123456789abcdef0123456789abcdef01234567"

/** A connector that fails each call with the given error and records the setup input. */
const fakeConnector = (fail: {
  connect: ForgeAlreadyConnected | ForgeAuthFailed
  status: ForgeNotConnected
}) => {
  const seen: Array<unknown> = []
  const layer = Layer.succeed(ForgeConnector, {
    connect: (input) => {
      seen.push(input)
      return Effect.fail(fail.connect)
    },
    status: Effect.fail(fail.status),
    disconnect: Effect.fail(new ForgeNotConnected()),
    ensureOnStart: Effect.succeed(Option.none()),
  })
  return { seen, layer }
}

const withClient = <A, E>(
  connector: Layer.Layer<ForgeConnector>,
  f: (client: RpcClient.FromGroup<typeof ForgeRpcs>) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcTest.makeClient(ForgeRpcs)
      return yield* f(client)
    }).pipe(Effect.scoped, Effect.provide(ForgeHandlersLive.pipe(Layer.provide(connector)))),
  )

describe("ForgeHandlersLive", () => {
  test("each connector error becomes ApiError with code = the error tag", async () => {
    const { layer } = fakeConnector({
      connect: new ForgeAlreadyConnected({ url: "http://127.0.0.1:3330" }),
      status: new ForgeNotConnected(),
    })
    const errors = await withClient(layer, (client) =>
      Effect.all([
        Effect.flip(client["forge.setup"]({ provider: "gitea", target: { _tag: "Managed" } })),
        Effect.flip(client["forge.status"]()),
        Effect.flip(client["forge.disconnect"]()),
      ]),
    )
    for (const e of errors) expect(e).toBeInstanceOf(ApiError)
    expect(errors.map((e) => (e as ApiError).code)).toEqual([
      "ForgeAlreadyConnected",
      "ForgeNotConnected",
      "ForgeNotConnected",
    ])
    // No message of its own: the fields in words, so the user sees which forge.
    expect((errors[0] as ApiError).message).toContain("http://127.0.0.1:3330")
    expect((errors[1] as ApiError).message.length).toBeGreaterThan(0)
  })

  test("the token reaches the connector redacted and never shows in the error", async () => {
    const { seen, layer } = fakeConnector({
      connect: new ForgeAuthFailed({ url: "https://git.example.com", reason: "401" }),
      status: new ForgeNotConnected(),
    })
    const error = await withClient(layer, (client) =>
      Effect.flip(
        client["forge.setup"]({
          provider: "gitea",
          target: {
            _tag: "External",
            url: "https://git.example.com",
            token: Redacted.make(TOKEN),
          },
        }),
      ),
    )
    expect((error as ApiError).code).toBe("ForgeAuthFailed")
    expect((error as ApiError).message).toBe("401")
    expect(JSON.stringify(error)).not.toContain(TOKEN)
    const input = seen[0] as { target: { token: Redacted.Redacted<string> } }
    expect(Redacted.isRedacted(input.target.token)).toBe(true)
    expect(Redacted.value(input.target.token)).toBe(TOKEN)
    expect(String(input.target.token)).not.toContain(TOKEN)
  })
})
