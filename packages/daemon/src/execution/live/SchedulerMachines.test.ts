import { describe, expect, test } from "bun:test"
import type { Change, ProjectId, Task, TaskId } from "@agent-os/domain"
import { DateTime, Effect } from "effect"
import { assertPath, Machine, simulate } from "effect-machine"
import { AgentProtocolError } from "../../agent/index.ts"
import { GitError } from "../../git/index.ts"
import type { AttemptOutcome } from "../TaskRunner.ts"
import {
  AttemptEvent,
  AttemptsInFlight,
  makeAttemptMachine,
  makeProjectRunMachine,
  ProjectRunEvent,
} from "./SchedulerMachines.ts"

const PROJECT = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const TASK = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FA1" as TaskId
const claimedTask = (attempts: number) => ({ id: TASK, attempts }) as Task

const attemptMachineThatRecords = (
  attempts: number,
  runAttempt: Effect.Effect<AttemptOutcome, unknown>,
) => {
  const applied: Array<Change> = []
  const toParent: Array<typeof ProjectRunEvent.Type> = []
  const machine = makeAttemptMachine({
    task: claimedTask(attempts),
    attemptsInFlight: new AttemptsInFlight(),
    attemptSteps: {
      runAttempt: () => runAttempt,
      applyChange: (change) => Effect.sync(() => void applied.push(change)),
    },
    sendToProject: (event) => Effect.sync(() => void toParent.push(event)),
  })
  return { machine, applied, toParent }
}

const runToEnd = async (attempts: number, runAttempt: Effect.Effect<AttemptOutcome, unknown>) => {
  const recorded = attemptMachineThatRecords(attempts, runAttempt)
  await Effect.runPromise(Machine.run(recorded.machine))
  return { applied: recorded.applied, toParent: recorded.toParent.map(eventInWords) }
}

const eventInWords = (event: typeof ProjectRunEvent.Type) =>
  event._tag === "AttemptEnded"
    ? `AttemptEnded(startNextPassNow: ${event.startNextPassNow})`
    : event._tag === "DeviceProblem"
      ? `DeviceProblem(${event.reason})`
      : event._tag

describe("project run machine", () => {
  const stopped: Array<string> = []
  const attemptsInFlight = new AttemptsInFlight()
  attemptsInFlight.add(PROJECT, { task: TASK, attempt: 1, since: DateTime.makeUnsafe(0) })
  attemptsInFlight.attachActor(TASK, {
    send: () => Effect.sync(() => void stopped.push(TASK)),
    call: () => Effect.die("unused"),
  })
  const machine = makeProjectRunMachine({
    project: PROJECT,
    attemptsInFlight,
    passSteps: {
      expireStaleClaims: Effect.void,
      readyTasks: Effect.succeed([]),
      parallelAttempts: Effect.succeed(1),
      claim: () => Effect.succeedNone,
    },
    attemptSteps: { runAttempt: () => Effect.never, applyChange: () => Effect.void },
    sendToProject: () => Effect.void,
    oneAtATime: (pass) => pass,
    interval: "1 hour",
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

  test("the user's pause stops the children; a device problem does not", async () => {
    await path([ProjectRunEvent.DeviceProblem({ reason: "git" })], ["Passing", "Paused"])
    expect(stopped).toEqual([])
    await path([ProjectRunEvent.Pause({ reason: "the user" })], ["Passing", "Paused"])
    expect(stopped).toEqual([TASK])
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
    expect(end.toParent).toEqual(["AttemptEnded(startNextPassNow: true)"])
  })

  test("an agent error releases the task before the last attempt and fails it at the last", async () => {
    const agentError = Effect.fail(new AgentProtocolError({ reason: "broken pipe" }))
    const early = await runToEnd(2, agentError)
    expect(early.applied).toEqual([
      { type: "task.released", payload: { task: TASK, note: "AgentProtocolError: broken pipe" } },
    ])
    expect(early.toParent).toEqual(["AttemptEnded(startNextPassNow: false)"])
    const last = await runToEnd(3, agentError)
    expect(last.applied).toEqual([
      {
        type: "task.failed",
        payload: { task: TASK, note: "attempt 3: AgentProtocolError: broken pipe" },
      },
    ])
  })

  test("a device error or a defect releases the task and tells the parent first", async () => {
    const gitError = Effect.fail(new GitError({ command: "git fetch", exitCode: 128, stderr: "x" }))
    const device = await runToEnd(3, gitError)
    expect(device.applied.map((change) => change.type)).toEqual(["task.released"])
    expect(device.toParent).toEqual([
      "DeviceProblem(GitError: x)",
      "AttemptEnded(startNextPassNow: false)",
    ])
    const defect = await runToEnd(1, Effect.die("boom"))
    expect(defect.toParent[0]).toBe("DeviceProblem(boom)")
  })

  test("a stop releases a running task", async () => {
    const recorded = attemptMachineThatRecords(1, Effect.never)
    await Effect.runPromise(
      assertPath(recorded.machine, [AttemptEvent.Stop], ["Running", "Stopped"]),
    )
    expect(recorded.applied).toEqual([
      { type: "task.released", payload: { task: TASK, note: "stopped" } },
    ])
    expect(recorded.toParent.map(eventInWords)).toEqual(["AttemptEnded(startNextPassNow: true)"])
  })
})
