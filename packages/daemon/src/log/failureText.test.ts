import { describe, expect, test } from "bun:test"
import { Cause } from "effect"
import { GitError } from "../git/index.ts"
import { StateError } from "../state/index.ts"
import { textOfCause, textOfFailure } from "./failureText.ts"

describe("textOfFailure", () => {
  test("one of our errors: its tag and its fields", () => {
    expect(textOfFailure(new StateError({ reason: "disk full" }))).toBe("StateError: disk full")
    expect(
      textOfFailure(new GitError({ command: "git push", exitCode: 128, stderr: "no access" })),
    ).toBe("GitError: no access\ncommand: git push\nexitCode: 128")
  })

  test("another error: its stack, and each cause inside it", () => {
    const text = textOfFailure(
      new TypeError("outer", { cause: new StateError({ reason: "disk full" }) }),
    )
    expect(text).toStartWith("TypeError: outer\n    at ")
    expect(text).toEndWith("caused by StateError: disk full")
  })

  test("an error that is its own cause ends", () => {
    const error = new Error("loop")
    error.cause = error
    expect(textOfFailure(error)).toContain("caused by Error: loop")
  })

  test("an object that contains itself, or a value that JSON does not know, has a text", () => {
    const failure: Record<string, unknown> = { size: 1n }
    failure.self = failure
    expect(textOfFailure(failure)).toContain("size")
  })
})

test("textOfCause has every failure", () => {
  const cause = Cause.combine(Cause.fail(new StateError({ reason: "one" })), Cause.die("two"))
  expect(textOfCause(cause)).toBe("StateError: one\ntwo")
})
