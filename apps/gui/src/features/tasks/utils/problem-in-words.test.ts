import { describe, expect, test } from "bun:test"
import {
  lastAttemptProblemInWords,
  problemInWords,
  taskFailureInWords,
} from "./problem-in-words.ts"

describe("problemInWords", () => {
  test("a known code gets its own words, any other its text", () => {
    expect(problemInWords("AgentAuthRequired", "command claude")).toBe(
      "the agent needs you to sign in again",
    )
    expect(problemInWords("GitError", "git fetch failed")).toBe("git fetch failed")
    expect(problemInWords("SomeNewError", "SomeNewError")).toBe("an error with no details")
  })
})

describe("the note of a task", () => {
  test("why the last attempt did not finish it", () => {
    expect(lastAttemptProblemInWords("GitError: no repo")).toBe("The last attempt stopped: no repo")
    expect(lastAttemptProblemInWords("checks-failed: unit tests")).toBe(
      "The checks of the PR failed: unit tests",
    )
    expect(lastAttemptProblemInWords("stopped")).toBe("The last attempt was stopped")
    expect(lastAttemptProblemInWords("lease expired")).toBe(
      "The last attempt stopped: lease expired",
    )
  })

  test("why it failed", () => {
    expect(taskFailureInWords("attempt 3: AgentProtocolError: broken pipe")).toBe(
      "It failed after 3 attempts: broken pipe",
    )
    expect(taskFailureInWords("Not met: the tests pass")).toBe("Not met: the tests pass")
    expect(taskFailureInWords(undefined)).toBe("It failed with no details")
  })
})
