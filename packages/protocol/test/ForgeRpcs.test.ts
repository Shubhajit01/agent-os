import { describe, expect, test } from "bun:test"
import { Effect, Redacted, Schema } from "effect"
import { ForgeTarget } from "../src/index.ts"

const Json = Schema.fromJsonString(ForgeTarget)

describe("forge.setup target", () => {
  test("the token crosses the socket as text and comes back Redacted", async () => {
    const target = await Effect.runPromise(
      Schema.decodeUnknownEffect(Json)(
        JSON.stringify({ _tag: "External", url: "http://127.0.0.1:3330", token: "s3cret" }),
      ),
    )
    if (target._tag !== "External") throw new Error("expected External")
    expect(Redacted.isRedacted(target.token)).toBe(true)
    expect(String(target.token)).not.toContain("s3cret")
    expect(Redacted.value(target.token)).toBe("s3cret")
  })

  test("an empty token is refused", async () => {
    const exit = await Effect.runPromiseExit(
      Schema.decodeUnknownEffect(ForgeTarget)({ _tag: "External", url: "http://x", token: "" }),
    )
    expect(exit._tag).toBe("Failure")
  })
})
