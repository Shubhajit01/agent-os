import { describe, expect, test } from "bun:test"
import type { Change, TaskId } from "@agent-os/domain"
import { Effect } from "effect"
import { assertPath, Machine, simulate } from "effect-machine"
import { AgentProtocolError } from "../../agent/index.ts"
import { GitError } from "../../git/index.ts"
import {
  AttemptEvent,
  makeAttemptMachine,
  makeProjectRunMachine,
  ProjectRunEvent,
} from "./SchedulerMachines.ts"

const verified: Change = { type: "task.verified", payload: { task: "tsk_1" as TaskId } }

const endOfAttempt = (attempt: number, runAttempt: Effect.Effect<Change, unknown>) =>
  Effect.runPromise(Machine.run(makeAttemptMachine({ attempt, runAttempt })))

describe("project run machine", () => {
  const machine = makeProjectRunMachine(undefined)
  const path = (events: ReadonlyArray<typeof ProjectRunEvent.Type>, states: Array<string>) =>
    Effect.runPromise(assertPath(machine, events, states))

  test("a pass runs on start; a wake after it runs the next", async () => {
    await path(
      [ProjectRunEvent.PassEnded, ProjectRunEvent.Wake, ProjectRunEvent.PassEnded],
      ["Passing", "Idle", "Passing", "Idle"],
    )
  })

  test("a wake during a pass runs one more pass after it", async () => {
    const { states } = await Effect.runPromise(
      simulate(machine, [
        ProjectRunEvent.Wake,
        ProjectRunEvent.PassEnded,
        ProjectRunEvent.PassEnded,
      ]),
    )
    expect(states.map((state) => state._tag === "Passing" && state.wokenDuringPass)).toEqual([
      false,
      true,
      false,
      false,
    ])
    expect(states.at(-1)?._tag).toBe("Idle")
  })

  test("a paused project ignores wakes until it resumes", async () => {
    await path(
      [
        ProjectRunEvent.Pause({ reason: "auth" }),
        ProjectRunEvent.Wake,
        ProjectRunEvent.IntervalElapsed,
        ProjectRunEvent.Resume,
      ],
      ["Passing", "Paused", "Passing"],
    )
  })
})

describe("attempt machine", () => {
  test("a turn that ends gives its final change", async () => {
    expect(await endOfAttempt(1, Effect.succeed(verified))).toEqual(
      expect.objectContaining({ _tag: "Ended", change: verified }),
    )
  })

  test("an agent error releases the task before the last attempt and fails it at the last", async () => {
    const agentError = Effect.fail(new AgentProtocolError({ reason: "broken pipe" }))
    expect((await endOfAttempt(2, agentError))._tag).toBe("RetryLater")
    expect(await endOfAttempt(3, agentError)).toEqual(
      expect.objectContaining({
        _tag: "GaveUp",
        note: "attempt 3: AgentProtocolError: broken pipe",
      }),
    )
  })

  test("a device error or a defect is a device problem at any attempt", async () => {
    const gitError = Effect.fail(new GitError({ command: "git fetch", exitCode: 128, stderr: "x" }))
    expect((await endOfAttempt(3, gitError))._tag).toBe("DeviceProblem")
    expect((await endOfAttempt(1, Effect.die("boom")))._tag).toBe("DeviceProblem")
  })

  test("a stop ends a running attempt", async () => {
    const machine = makeAttemptMachine({ attempt: 1, runAttempt: Effect.never })
    await Effect.runPromise(assertPath(machine, [AttemptEvent.Stop], ["Running", "Stopped"]))
  })
})
