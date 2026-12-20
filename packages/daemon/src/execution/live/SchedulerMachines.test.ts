import { describe, expect, test } from "bun:test"
import type { Change, Task, TaskId } from "@agent-os/domain"
import { Effect } from "effect"
import { assertPath, Machine, simulate } from "effect-machine"
import { AgentProtocolError } from "../../agent/index.ts"
import { GitError } from "../../git/index.ts"
import type { AttemptOutcome } from "../TaskRunner.ts"
import {
  AttemptEvent,
  makeAttemptMachine,
  makeProjectRunMachine,
  ProjectRunEvent,
} from "./SchedulerMachines.ts"

const TASK = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FA1" as TaskId
const claimedTask = (attempts: number) => ({ id: TASK, attempts }) as Task

const attemptMachineThatRecords = (
  attempts: number,
  runAttempt: Effect.Effect<AttemptOutcome, unknown>,
) => {
  const applied: Array<Change> = []
  const pauseReasons: Array<string> = []
  const machine = makeAttemptMachine({
    task: claimedTask(attempts),
    runAttempt,
    applyChange: (change) => Effect.sync(() => void applied.push(change)),
    pauseProject: (reason) => Effect.sync(() => void pauseReasons.push(reason)),
  })
  return { machine, applied, pauseReasons }
}

const runToEnd = async (attempts: number, runAttempt: Effect.Effect<AttemptOutcome, unknown>) => {
  const recorded = attemptMachineThatRecords(attempts, runAttempt)
  const startNextPassNow = await Effect.runPromise(Machine.run(recorded.machine))
  return { startNextPassNow, applied: recorded.applied, pauseReasons: recorded.pauseReasons }
}

describe("project run machine", () => {
  const stops: Array<string> = []
  const machine = makeProjectRunMachine({
    runPass: Effect.succeed(0),
    interval: "1 hour",
    stopAttempts: Effect.sync(() => void stops.push("stop")),
    passesRunByThemselves: false,
  })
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

  test("an attempt that ended starts a pass only when it says so", async () => {
    await path(
      [
        ProjectRunEvent.PassEnded,
        ProjectRunEvent.AttemptEnded({ startNextPassNow: false }),
        ProjectRunEvent.AttemptEnded({ startNextPassNow: true }),
      ],
      ["Passing", "Idle", "Passing"],
    )
  })

  test("the user's pause stops attempts; a device problem does not", async () => {
    stops.length = 0
    await path([ProjectRunEvent.DeviceProblem({ reason: "git" })], ["Passing", "Paused"])
    expect(stops).toEqual([])
    await path([ProjectRunEvent.Pause({ reason: "the user" })], ["Passing", "Paused"])
    expect(stops).toEqual(["stop"])
  })

  test("a paused project ignores wakes and ended attempts until it resumes", async () => {
    await path(
      [
        ProjectRunEvent.Pause({ reason: "auth" }),
        ProjectRunEvent.Wake,
        ProjectRunEvent.IntervalElapsed,
        ProjectRunEvent.AttemptEnded({ startNextPassNow: true }),
        ProjectRunEvent.Resume,
      ],
      ["Passing", "Paused", "Passing"],
    )
  })
})

describe("attempt machine", () => {
  test("a turn that ends applies its final change and starts the next pass now", async () => {
    const end = await runToEnd(1, Effect.succeed({ _tag: "Verified", branch: "b", head: "h" }))
    expect(end.applied).toEqual([{ type: "task.verified", payload: { task: TASK } }])
    expect(end.startNextPassNow).toBe(true)
  })

  test("an agent error releases the task before the last attempt and fails it at the last", async () => {
    const agentError = Effect.fail(new AgentProtocolError({ reason: "broken pipe" }))
    const early = await runToEnd(2, agentError)
    expect(early.applied).toEqual([
      { type: "task.released", payload: { task: TASK, note: "AgentProtocolError: broken pipe" } },
    ])
    expect(early.startNextPassNow).toBe(false)
    const last = await runToEnd(3, agentError)
    expect(last.applied).toEqual([
      {
        type: "task.failed",
        payload: { task: TASK, note: "attempt 3: AgentProtocolError: broken pipe" },
      },
    ])
  })

  test("a device error or a defect releases the task and pauses the project", async () => {
    const gitError = Effect.fail(new GitError({ command: "git fetch", exitCode: 128, stderr: "x" }))
    const device = await runToEnd(3, gitError)
    expect(device.applied.map((change) => change.type)).toEqual(["task.released"])
    expect(device.pauseReasons).toEqual(["GitError: x"])
    const defect = await runToEnd(1, Effect.die("boom"))
    expect(defect.pauseReasons).toEqual(["boom"])
  })

  test("a stop releases a running task", async () => {
    const recorded = attemptMachineThatRecords(1, Effect.never)
    await Effect.runPromise(
      assertPath(recorded.machine, [AttemptEvent.Stop], ["Running", "Stopped"]),
    )
    expect(recorded.applied).toEqual([
      { type: "task.released", payload: { task: TASK, note: "stopped" } },
    ])
  })
})
