import { describe, expect, test } from "bun:test"
import { giteaFailure } from "./Gitea.ts"

describe("giteaFailure", () => {
  test("time-out and a bad answer", () => {
    expect(giteaFailure({ _tag: "TimeoutError" })).toEqual({ _tag: "Timeout" })
    expect(giteaFailure({ _tag: "SchemaError" })).toEqual({ _tag: "BadAnswer" })
  })
  test("a status the client names for the operation", () => {
    expect(giteaFailure({ _tag: "409" })).toEqual({ _tag: "Status", status: 409, documented: true })
  })
  test("another status", () => {
    const e = {
      _tag: "HttpClientError",
      reason: { _tag: "StatusCodeError", response: { status: 502 } },
    }
    expect(giteaFailure(e)).toEqual({ _tag: "Status", status: 502, documented: false })
  })
  test("no answer", () => {
    const e = { _tag: "HttpClientError", reason: { _tag: "TransportError" } }
    expect(giteaFailure(e)).toEqual({ _tag: "NoAnswer", text: "TransportError" })
  })
  test("anything else", () => {
    expect(giteaFailure({ _tag: "Boom" })).toEqual({ _tag: "Other", text: "Boom" })
    expect(giteaFailure("plain")).toEqual({ _tag: "Other", text: "plain" })
  })
})
