import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { flush } from "solid-js"
import { createExpectedChanges, expectedChangeOf } from "./expected-changes.ts"
import type { AnswerFromDaemon, DaemonQuestion } from "./kept-answers.ts"

const rulesQuestion: DaemonQuestion<ReadonlyArray<string>> = {
  key: "rules",
  ask: () => Effect.succeed([]),
}
const withoutRule = (revoked: string) =>
  expectedChangeOf(rulesQuestion, (rules) => rules.filter((rule) => rule !== revoked))

const rulesAskedAs = (askNumber: number): AnswerFromDaemon<ReadonlyArray<string>> => ({
  questionKey: "rules",
  askNumber,
  answer: ["read", "write", "push"],
})

describe("createExpectedChanges", () => {
  test("while a change is saved, every answer shows it, also one that was asked after the press", () => {
    const expectedChanges = createExpectedChanges()
    expectedChanges.show([withoutRule("push")])
    flush()
    expect(expectedChanges.answerWithChanges(rulesAskedAs(1))).toEqual(["read", "write"])
    expect(expectedChanges.answerWithChanges(rulesAskedAs(2))).toEqual(["read", "write"])
  })

  test("after the save, only an answer from before it needs the change", () => {
    const expectedChanges = createExpectedChanges()
    const onScreen = expectedChanges.show([withoutRule("push")])
    onScreen.areSaved(4)
    flush()
    expect(expectedChanges.answerWithChanges(rulesAskedAs(4))).toEqual(["read", "write"])
    const askedAfterTheSave = rulesAskedAs(5)
    expect(expectedChanges.answerWithChanges(askedAfterTheSave)).toBe(askedAfterTheSave.answer)
  })

  test("a change that was not saved goes away, and the other changes stay", () => {
    const expectedChanges = createExpectedChanges()
    expectedChanges.show([withoutRule("push")])
    const refused = expectedChanges.show([withoutRule("write")])
    flush()
    expect(expectedChanges.answerWithChanges(rulesAskedAs(1))).toEqual(["read"])
    refused.takeBack()
    flush()
    expect(expectedChanges.answerWithChanges(rulesAskedAs(1))).toEqual(["read", "write"])
  })

  test("the answer to another question stays as it is", () => {
    const expectedChanges = createExpectedChanges()
    expectedChanges.show([withoutRule("push")])
    flush()
    const tasks = { questionKey: "tasks", askNumber: 1, answer: ["push"] }
    expect(expectedChanges.answerWithChanges(tasks)).toBe(tasks.answer)
  })
})
