import { describe, expect, test } from "bun:test"
import { Effect, Stream } from "effect"
import { followAttemptLog } from "./follow-attempt-log.ts"

describe("followAttemptLog", () => {
  test("an attempt with no log yet is asked again until its lines come", async () => {
    const answers = [Stream.empty, Stream.empty, Stream.make("agent started", "edit a.ts")]
    let opened = 0
    let shown: ReadonlyArray<string> = []
    await Effect.runPromise(
      followAttemptLog({
        openLog: () => answers[opened++] ?? Stream.empty,
        attemptIsRunning: () => opened < answers.length,
        showLines: (lines) => {
          shown = lines
        },
        retryAfter: "1 millis",
      }),
    )
    expect(opened).toBe(3)
    expect(shown).toEqual(["agent started", "edit a.ts"])
  })

  test("an attempt that ended is read once", async () => {
    let opened = 0
    await Effect.runPromise(
      followAttemptLog({
        openLog: () => {
          opened += 1
          return Stream.make("done")
        },
        attemptIsRunning: () => false,
        showLines: () => {},
        retryAfter: "1 millis",
      }),
    )
    expect(opened).toBe(1)
  })
})
