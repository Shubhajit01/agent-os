import type { Change, HistoryEntry } from "./Changes.ts"
import type { TaskId } from "./Ids.ts"

/** The changes that start or end an attempt or a task: all that the functions below read. */
export const ATTEMPT_CHANGES = [
  "task.started",
  "task.attempt.failed",
  "task.failed",
  "task.verified",
  "task.released",
  "task.done",
] as const satisfies ReadonlyArray<Change["type"]>

/** One attempt of a task: attempts count from 1 in each task. */
export interface AttemptOfTask {
  readonly task: TaskId
  readonly attempt: number
}

/**
 * The attempts in `history` (oldest first) that failed before their work was accepted for a pull
 * request. A stopped attempt did not fail, and a pull request that was closed later is no failed attempt.
 */
export const failedAttemptsIn = (
  history: ReadonlyArray<HistoryEntry>,
): ReadonlyArray<AttemptOfTask> => {
  const runningAttempts = new Map<TaskId, number>()
  const failedAttempts: Array<AttemptOfTask> = []
  for (const { change } of history) {
    switch (change.type) {
      case "task.started":
        runningAttempts.set(change.payload.task, change.payload.attempt)
        break
      case "task.attempt.failed":
      case "task.failed": {
        const { task } = change.payload
        const attempt = runningAttempts.get(task)
        if (attempt !== undefined) failedAttempts.push({ task, attempt })
        runningAttempts.delete(task)
        break
      }
      case "task.verified":
      case "task.done":
      case "task.released":
        runningAttempts.delete(change.payload.task)
        break
    }
  }
  return failedAttempts
}

/** How many tasks in `history` ended with a merged pull request. */
export const countMergedTasksIn = (history: ReadonlyArray<HistoryEntry>): number =>
  history.filter(
    ({ change }) => change.type === "task.done" && change.payload.result.kind === "merged",
  ).length
