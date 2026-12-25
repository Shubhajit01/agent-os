import { describe, expect, test } from "bun:test"
import { readSignInCodeFromFragment, rpcWebSocketAddress } from "./sign-in-address.ts"

describe("readSignInCodeFromFragment", () => {
  test("finds the code that agent-os open put in the fragment", () => {
    expect(readSignInCodeFromFragment("#code=abc123")).toBe("abc123")
  })

  test("finds no code in an empty or other fragment", () => {
    expect(readSignInCodeFromFragment("")).toBeUndefined()
    expect(readSignInCodeFromFragment("#code=")).toBeUndefined()
    expect(readSignInCodeFromFragment("#tab=tasks")).toBeUndefined()
  })
})

describe("rpcWebSocketAddress", () => {
  test("points at /rpc on the page's own host, with the token", () => {
    expect(rpcWebSocketAddress("http://127.0.0.1:53121", "t0k")).toBe(
      "ws://127.0.0.1:53121/rpc?token=t0k",
    )
  })
})
