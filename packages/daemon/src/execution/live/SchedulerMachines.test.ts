import { describe, expect, test } from "bun:test"
import type { Change, ProjectId, Task, TaskId } from "@agent-os/domain"
import { DateTime, Effect } from "effect"
import { assertPath, Machine } from "effect-machine"
import { AgentProtocolError } from "../../agent/index.ts"
import { GitError } from "../../git/index.ts"
import type { AttemptOutcome } from "../TaskRunner.ts"
import { ReviewMachinesOfProjects } from "./ReviewMachine.ts"
import {
  AttemptEvent,
  AttemptsInFlight,
  makeAttemptMachine,
  makeProjectRunMachine,
  ProjectRunEvent,
  type ProjectRunOptions,
  ProjectRunState,
} from "./SchedulerMachines.ts"

const PULL_REQUEST = { title: "feat: do it", body: "did it" }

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
    ? `AttemptEnded(startReadyTasksNow: ${event.startReadyTasksNow})`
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
  const optionsWith = (
    expireStaleClaims: Effect.Effect<void>,
    claimsOnItsOwn: boolean,
  ): ProjectRunOptions => ({
    project: PROJECT,
    attemptsInFlight,
    claimSteps: {
      expireStaleClaims,
      readyTasks: Effect.succeed([]),
      parallelAttempts: Effect.succeed(1),
      claim: () => Effect.succeedNone,
    },
    attemptSteps: { runAttempt: () => Effect.never, applyChange: () => Effect.void },
    sendToProject: () => Effect.void,
    oneClaimRoundAtATime: <A>(claimRound: Effect.Effect<A>) => claimRound,
    interval: "1 hour",
    claimsOnItsOwn,
    reviewMachines: new ReviewMachinesOfProjects(),
    reviewSteps: { syncPullRequests: Effect.die("unused"), pollSeconds: Effect.succeed(30) },
    checksPullRequestsOnItsOwn: false,
  })
  const machine = makeProjectRunMachine(optionsWith(Effect.void, false))
  const path = (events: ReadonlyArray<typeof ProjectRunEvent.Type>, states: Array<string>) =>
    Effect.runPromise(assertPath(machine, events, states))

  test("it starts ready tasks on start, then waits for work until a wake", async () => {
    await path(
      [ProjectRunEvent.ReadyTasksStarted, ProjectRunEvent.Wake, ProjectRunEvent.ReadyTasksStarted],
      ["StartingReadyTasks", "WaitingForWork", "StartingReadyTasks", "WaitingForWork"],
    )
  })

  test("a wake while it starts ready tasks runs one more round after it", async () => {
    let rounds = 0
    const slowRound = Effect.andThen(
      Effect.sync(() => {
        rounds += 1
      }),
      Effect.sleep("30 millis"),
    )
    const result = await Effect.runPromise(
      Effect.scoped(
        Machine.scoped(
          Effect.gen(function* () {
            const actor = yield* Machine.spawn(makeProjectRunMachine(optionsWith(slowRound, true)))
            yield* actor.start
            yield* Effect.sleep("10 millis")
            yield* actor.send(ProjectRunEvent.Wake)
            yield* actor.waitFor(ProjectRunState.WaitingForWork)
            yield* Effect.sleep("50 millis")
            return { rounds, state: (yield* actor.snapshot)._tag }
          }),
        ),
      ),
    )
    expect(result).toEqual({ rounds: 2, state: "WaitingForWork" })
  })

  test("its review machine child checks PRs at start, after an ended attempt and at resume", async () => {
    let reviewRounds = 0
    const options: ProjectRunOptions = {
      ...optionsWith(Effect.void, false),
      attemptsInFlight: new AttemptsInFlight(),
      reviewMachines: new ReviewMachinesOfProjects(),
      reviewSteps: {
        syncPullRequests: Effect.sync(() => {
          reviewRounds += 1
          return {
            linkedPullRequests: 0,
            mergedPullRequests: 0,
            completedTasks: 0,
            updatedPullRequestBranches: 0,
            tasksSentBackToAgent: 0,
            failedTasks: 0,
            closedPullRequests: 0,
          }
        }),
        pollSeconds: Effect.succeed(3600),
      },
      checksPullRequestsOnItsOwn: true,
    }
    const roundsAfter = await Effect.runPromise(
      Effect.scoped(
        Machine.scoped(
          Effect.gen(function* () {
            const actor = yield* Machine.spawn(makeProjectRunMachine(options))
            yield* actor.start
            yield* Effect.sleep("20 millis")
            const atStart = reviewRounds
            yield* actor.send(ProjectRunEvent.AttemptEnded({ startReadyTasksNow: true }))
            yield* Effect.sleep("20 millis")
            const afterAttempt = reviewRounds
            yield* actor.send(ProjectRunEvent.Pause({ reason: "the user paused" }))
            yield* actor.send(ProjectRunEvent.AttemptEnded({ startReadyTasksNow: true }))
            yield* Effect.sleep("20 millis")
            const whilePaused = reviewRounds
            yield* actor.send(ProjectRunEvent.Resume)
            yield* Effect.sleep("20 millis")
            return { atStart, afterAttempt, whilePaused, afterResume: reviewRounds }
          }),
        ),
      ),
    )
    expect(roundsAfter).toEqual({ atStart: 1, afterAttempt: 2, whilePaused: 2, afterResume: 3 })
  })

  test("an attempt that ended starts ready tasks only when it says so", async () => {
    await path(
      [
        ProjectRunEvent.ReadyTasksStarted,
        ProjectRunEvent.AttemptEnded({ startReadyTasksNow: false }),
        ProjectRunEvent.AttemptEnded({ startReadyTasksNow: true }),
      ],
      ["StartingReadyTasks", "WaitingForWork", "StartingReadyTasks"],
    )
  })

  test("the user's pause stops the children; a device problem does not", async () => {
    await path([ProjectRunEvent.DeviceProblem({ reason: "git" })], ["StartingReadyTasks", "Paused"])
    expect(stopped).toEqual([])
    await path([ProjectRunEvent.Pause({ reason: "the user" })], ["StartingReadyTasks", "Paused"])
    expect(stopped).toEqual([TASK])
  })

  test("a paused project ignores wakes and ended attempts until it resumes", async () => {
    await path(
      [
        ProjectRunEvent.Pause({ reason: "auth" }),
        ProjectRunEvent.Wake,
        ProjectRunEvent.IntervalElapsed,
        ProjectRunEvent.AttemptEnded({ startReadyTasksNow: true }),
        ProjectRunEvent.Resume,
      ],
      ["StartingReadyTasks", "Paused", "StartingReadyTasks"],
    )
  })
})

describe("attempt machine", () => {
  test("a turn that ends applies its final change and starts the next pass now", async () => {
    const ended = await runToEnd(
      1,
      Effect.succeed({ _tag: "Verified", branch: "b", head: "h", pullRequest: PULL_REQUEST }),
    )
    expect(ended.applied).toEqual([
      { type: "task.verified", payload: { task: TASK, pullRequest: PULL_REQUEST } },
    ])
    expect(ended.toParent).toEqual(["AttemptEnded(startReadyTasksNow: true)"])
  })

  test("an agent error releases the task before the last attempt and fails it at the last", async () => {
    const agentError = Effect.fail(new AgentProtocolError({ reason: "broken pipe" }))
    const early = await runToEnd(2, agentError)
    expect(early.applied).toEqual([
      { type: "task.released", payload: { task: TASK, note: "AgentProtocolError: broken pipe" } },
    ])
    expect(early.toParent).toEqual(["AttemptEnded(startReadyTasksNow: false)"])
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
      "AttemptEnded(startReadyTasksNow: false)",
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
    expect(recorded.toParent.map(eventInWords)).toEqual(["AttemptEnded(startReadyTasksNow: true)"])
  })
})
