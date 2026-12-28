import { expect, test } from "bun:test"
import { failureOfRun } from "./run-failure.ts"

test("only a run that did not end well is a failure", () => {
  expect(failureOfRun({ _tag: "EndedWithCode", exitCode: 0 })).toBeUndefined()
  expect(failureOfRun({ _tag: "StoppedByUser" })).toBeUndefined()
  expect(failureOfRun(undefined)).toBeUndefined()
  expect(failureOfRun({ _tag: "EndedWithCode", exitCode: 2 })).toBe("The app ended with code 2.")
  expect(failureOfRun({ _tag: "DidNotStart", problem: "no folder" })).toBe(
    "The app did not start: no folder",
  )
})
