import { describe, expect, test } from "bun:test"
import type { Change, Task, TaskId } from "@agent-os/domain"
import { Effect } from "effect"
import { AgentProtocolError, AgentUsageLimitReached } from "../../agent/index.ts"
import { GitError } from "../../git/index.ts"
import type { AttemptOutcome } from "../TaskRunner.ts"
import { runAttemptToItsEnd } from "./TaskAttempts.ts"

const PULL_REQUEST = { title: "feat: do it", body: "did it" }
const TASK = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FA1" as TaskId
const claimedTask = (attempts: number, failedAttempts = 0) =>
  ({ id: TASK, attempts, failedAttempts }) as Task

/** Runs one attempt to its end and gives what it did, in order. */
const runToEnd = async (
  attempts: number,
  runAttempt: Effect.Effect<AttemptOutcome, unknown>,
  failedAttempts = 0,
) => {
  const steps: Array<string> = []
  await Effect.runPromise(
    runAttemptToItsEnd(
      {
        runAttempt: () => runAttempt,
        applyChange: (change: Change) =>
          Effect.sync(() => {
            const note = "note" in change.payload ? ` (${change.payload.note})` : ""
            steps.push(`apply ${change.type}${note}`)
          }),
        forgetAttempt: () => Effect.sync(() => void steps.push("forget")),
        pauseProject: (reason) =>
          Effect.sync(() => void steps.push(`pause: ${JSON.stringify(reason)}`)),
        waitUntilUsageLimitResets: () => Effect.sync(() => void steps.push("wait for the limit")),
        wakeProject: Effect.sync(() => void steps.push("wake")),
      },
      claimedTask(attempts, failedAttempts),
    ),
  )
  return steps
}

describe("an attempt in the background", () => {
  test("an attempt that ends applies its final change and wakes the project", async () => {
    const verified = {
      _tag: "Verified",
      branch: "b",
      head: "h",
      pullRequest: PULL_REQUEST,
    } as const
    expect(await runToEnd(1, Effect.succeed(verified))).toEqual([
      "apply task.verified",
      "forget",
      "wake",
    ])
  })

  test("an agent error plans the task again, and fails it at the third failed attempt", async () => {
    const agentError = Effect.fail(new AgentProtocolError({ reason: "broken pipe" }))
    expect(await runToEnd(1, agentError)).toEqual([
      "apply task.attempt.failed (AgentProtocolError: broken pipe)",
      "forget",
    ])
    expect(await runToEnd(3, agentError, 2)).toEqual([
      "apply task.failed (attempt 3: AgentProtocolError: broken pipe)",
      "forget",
    ])
  })

  test("a reached usage limit releases the task, never fails it, and does not pause the project", async () => {
    const limit = Effect.fail(new AgentUsageLimitReached({ reason: "weekly limit" }))
    expect(await runToEnd(3, limit, 2)).toEqual([
      "wait for the limit",
      "apply task.released (AgentUsageLimitReached: weekly limit)",
      "forget",
    ])
  })

  test("an attempt that the user paused does not count as a failed one", async () => {
    const agentError = Effect.fail(new AgentProtocolError({ reason: "broken pipe" }))
    expect(await runToEnd(5, agentError, 1)).toEqual([
      "apply task.attempt.failed (AgentProtocolError: broken pipe)",
      "forget",
    ])
  })

  test("a device error or a defect pauses the project first, then releases the task", async () => {
    const gitError = new GitError({ command: "git fetch", exitCode: 128, stderr: "no repo" })
    expect(await runToEnd(1, Effect.fail(gitError))).toEqual([
      `pause: ${JSON.stringify({ _tag: "PausedByError", errorCode: "GitError", message: "no repo", task: TASK })}`,
      "apply task.released (GitError: no repo)",
      "forget",
    ])
    expect((await runToEnd(1, Effect.die("boom")))[0]).toBe(
      `pause: ${JSON.stringify({ _tag: "PausedByError", errorCode: "Defect", message: "boom", task: TASK })}`,
    )
  })

  test("a stop releases the running task and wakes the project", async () => {
    expect(await runToEnd(1, Effect.interrupt)).toEqual([
      "apply task.released (stopped)",
      "forget",
      "wake",
    ])
  })
})
