import { describe, expect, test } from "bun:test"
import { errorText, StateError, stateError } from "./Errors.ts"

describe("errorText", () => {
  test("a text reason first", () => {
    expect(errorText({ reason: "disk full", message: "other" })).toBe("disk full")
  })
  test("else a message that is not empty", () => {
    expect(errorText({ reason: { _tag: "Locked" }, message: "database is locked" })).toBe(
      "database is locked",
    )
    expect(errorText(new Error("boom"))).toBe("boom")
  })
  test("else the value as text", () => {
    expect(errorText("plain")).toBe("plain")
    expect(errorText({ message: "" })).toBe("[object Object]")
  })
})

describe("stateError", () => {
  test("keeps a StateError as it is", () => {
    const e = new StateError({ reason: "x" })
    expect(stateError(e)).toBe(e)
  })
  test("wraps anything else with its text", () => {
    expect(stateError(new Error("boom"))).toMatchObject({ _tag: "StateError", reason: "boom" })
  })
})
