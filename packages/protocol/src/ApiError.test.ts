import { describe, expect, test } from "bun:test"
import { describeError, toApiError } from "./ApiError.ts"

/** Like a tagged error: the fields are its own keys, `message` is not (unless given). */
const failure = (fields: Record<string, unknown>) => {
  const e = { _tag: "SomeError", ...fields }
  if (!("message" in fields)) Object.defineProperty(e, "message", { value: "", enumerable: false })
  return e as { _tag: string; message: string }
}

describe("describeError", () => {
  test("its own message first", () => {
    expect(describeError(failure({ message: "own words", reason: "r" }), "named")).toBe("own words")
  })
  test("then the reason, after the step when there is one", () => {
    expect(describeError(failure({ reason: "disk full" }), "values")).toBe("disk full")
    expect(describeError(failure({ step: "pull", reason: "no network" }), "values")).toBe(
      "pull: no network",
    )
  })
  test("then stderr, when it is not empty", () => {
    expect(describeError(failure({ command: "git push", stderr: "denied" }), "named")).toBe(
      "denied",
    )
  })
  test("then the text fields, by value or by name", () => {
    const e = failure({ remote: "agent-os", url: "http://x", exitCode: 1 })
    expect(describeError(e, "values")).toBe("agent-os, http://x")
    expect(describeError(e, "named")).toBe("remote agent-os, url http://x")
  })
  test("else the tag", () => {
    expect(describeError(failure({}), "named")).toBe("SomeError")
  })
})

test("toApiError: code is the tag", () => {
  expect(toApiError(failure({ reason: "r" }), "values")).toMatchObject({
    _tag: "ApiError",
    code: "SomeError",
    message: "r",
  })
})
