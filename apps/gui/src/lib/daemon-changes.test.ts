import { expect, test } from "bun:test"
import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { TestClock } from "effect/testing"
import { stateChangesIn } from "./daemon-changes.ts"

const project = "prj_01JF0000000000000000000001" as ProjectId

/** How many times the screens load again when these events come one second apart. */
const reloadsAfter = (events: ReadonlyArray<DaemonEvent>) =>
  Effect.gen(function* () {
    const counting = yield* Stream.fromIterable(events).pipe(
      Stream.mapEffect((event) => Effect.as(Effect.sleep("1 second"), event)),
      stateChangesIn,
      Stream.runCount,
      Effect.forkChild({ startImmediately: true }),
    )
    yield* TestClock.adjust("10 seconds")
    return yield* Fiber.join(counting)
  }).pipe(Effect.provide(TestClock.layer()), Effect.runPromise)

test("an agent that reports its usage makes no screen load again", async () => {
  const usageReport: DaemonEvent = { _tag: "SpendingChanged", project }
  const projectAdded: DaemonEvent = { _tag: "ProjectListChanged", project }
  expect(await reloadsAfter([usageReport, usageReport, projectAdded, usageReport])).toBe(1)
})
