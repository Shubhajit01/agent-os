import { expect, test } from "bun:test"
import { DateTime } from "effect"
import { countMergedTasksIn, failedAttemptsIn } from "./AttemptHistory.ts"
import type { Change, HistoryEntry } from "./Changes.ts"
import type { DeviceId, TaskId } from "./Ids.ts"

const LOGIN = "tsk_01JF0000000000000000000001" as TaskId
const EXPORT = "tsk_01JF0000000000000000000002" as TaskId

const historyOf = (...changes: ReadonlyArray<Change>): ReadonlyArray<HistoryEntry> =>
  changes.map((change) => ({
    subject: LOGIN,
    at: DateTime.makeUnsafe("2026-12-27T00:00:00Z"),
    actor: { kind: "daemon", id: "dmn_01JF0000000000000000000001" as DeviceId },
    change,
  }))

const started = (task: TaskId, attempt: number): Change => ({
  type: "task.started",
  payload: { task, attempt },
})
const verified = (task: TaskId): Change => ({
  type: "task.verified",
  payload: { task, pullRequest: { title: "feat: login", body: "" } },
})

test("an attempt fails by an error of the agent or by the checks, each task on its own", () => {
  const history = historyOf(
    started(LOGIN, 1),
    started(EXPORT, 1),
    { type: "task.attempt.failed", payload: { task: LOGIN, note: "bad answer" } },
    started(LOGIN, 2),
    { type: "task.failed", payload: { task: LOGIN, note: "criteria not met" } },
    verified(EXPORT),
  )
  expect(failedAttemptsIn(history)).toEqual([
    { task: LOGIN, attempt: 1 },
    { task: LOGIN, attempt: 2 },
  ])
})

test("a stopped attempt, and one whose pull request was closed later, did not fail", () => {
  const history = historyOf(
    started(LOGIN, 1),
    { type: "task.released", payload: { task: LOGIN, note: "stopped" } },
    started(LOGIN, 2),
    verified(LOGIN),
    { type: "task.failed", payload: { task: LOGIN, note: "the pull request was closed" } },
  )
  expect(failedAttemptsIn(history)).toEqual([])
})

test("only a task with a merged pull request counts as merged", () => {
  const history = historyOf(
    { type: "task.done", payload: { task: LOGIN, result: { kind: "merged", commit: "abc" } } },
    { type: "task.done", payload: { task: EXPORT, result: { kind: "no-change", note: "" } } },
  )
  expect(countMergedTasksIn(history)).toBe(1)
})
