import { describe, expect, test } from "bun:test"
import { createActor, fromPromise, SimulatedClock } from "xstate"
import { type ForgeCheck, projectRunMachine, type RoundResult } from "./ProjectRunMachine.ts"

/** A machine whose rounds wait until the test ends them with `endRound`. */
const startMachine = () => {
  const clock = new SimulatedClock()
  const roundEnds: Array<(result: RoundResult) => void> = []
  let stoppedAttempts = 0
  let stoppedAttemptsWithNoAgent = 0
  const machine = projectRunMachine.provide({
    actors: {
      checkPullRequestsThenStartReadyTasks: fromPromise<RoundResult>(
        () => new Promise((resolve) => roundEnds.push(resolve)),
      ),
    },
    actions: {
      stopAttemptsOfProject: () => {
        stoppedAttempts += 1
      },
      stopAttemptsWhoseAgentHasNotStarted: () => {
        stoppedAttemptsWithNoAgent += 1
      },
    },
  })
  const actor = createActor(machine, { input: { secondsToNextRound: 30 }, clock }).start()
  const endRound = async (forge: ForgeCheck = { _tag: "Checked" }) => {
    roundEnds.at(-1)?.({ forge, secondsToNextRound: 30 })
    await Promise.resolve()
    await Promise.resolve()
  }
  return {
    actor,
    clock,
    endRound,
    rounds: () => roundEnds.length,
    stoppedAttempts: () => stoppedAttempts,
    stoppedAttemptsWithNoAgent: () => stoppedAttemptsWithNoAgent,
    state: () => JSON.stringify(actor.getSnapshot().value),
  }
}

describe("project run machine", () => {
  test("it runs a round on start, then waits for work until a wake", async () => {
    const run = startMachine()
    expect(run.state()).toBe('{"CheckingPullRequestsAndStartingReadyTasks":"NoWakeDuringRound"}')
    await run.endRound()
    expect(run.state()).toBe('"WaitingForWork"')
    run.actor.send({ type: "Wake" })
    expect(run.rounds()).toBe(2)
  })

  test("with no wake, the next round starts after review.pollSeconds", async () => {
    const run = startMachine()
    await run.endRound()
    run.clock.increment(29_000)
    expect(run.rounds()).toBe(1)
    run.clock.increment(1_000)
    expect(run.rounds()).toBe(2)
  })

  test("a wake during a round runs one more round right after it", async () => {
    const run = startMachine()
    run.actor.send({ type: "Wake" })
    run.actor.send({ type: "Wake" })
    expect(run.state()).toBe('{"CheckingPullRequestsAndStartingReadyTasks":"WokenDuringRound"}')
    await run.endRound()
    expect(run.rounds()).toBe(2)
    await run.endRound()
    expect(run.state()).toBe('"WaitingForWork"')
  })

  const noForgeToken = {
    _tag: "PausedByError",
    errorCode: "ForgeNotConnected",
    message: "no token",
  } as const

  test("a forge that does not answer is kept for the status; a lost access pauses", async () => {
    const run = startMachine()
    await run.endRound({ _tag: "Unreachable", reason: "timeout" })
    expect(run.actor.getSnapshot().context.forgeUnreachableReason).toBe("timeout")
    run.actor.send({ type: "Wake" })
    await run.endRound({ _tag: "AccessLost", reason: noForgeToken })
    expect(run.state()).toBe('"Paused"')
    expect(run.actor.getSnapshot().context.pauseReason).toEqual(noForgeToken)
  })

  test("the user's pause stops all attempts; a device problem only those with no agent yet", () => {
    const run = startMachine()
    run.actor.send({
      type: "DeviceProblem",
      reason: { _tag: "PausedByError", errorCode: "GitError", message: "git failed" },
    })
    expect(run.state()).toBe('"Paused"')
    expect(run.stoppedAttempts()).toBe(0)
    expect(run.stoppedAttemptsWithNoAgent()).toBe(1)
    run.actor.send({ type: "Pause" })
    expect(run.stoppedAttempts()).toBe(1)
    expect(run.actor.getSnapshot().context.pauseReason).toEqual({ _tag: "PausedByUser" })
  })

  test("resume starts a round also when the project is not paused", async () => {
    const run = startMachine()
    await run.endRound()
    run.actor.send({ type: "Resume" })
    expect(run.rounds()).toBe(2)
  })

  test("a paused project ignores wakes and the timer until it resumes", async () => {
    const run = startMachine()
    run.actor.send({ type: "Pause" })
    run.actor.send({ type: "Wake" })
    run.clock.increment(60_000)
    expect(run.rounds()).toBe(1)
    run.actor.send({ type: "Resume" })
    expect(run.rounds()).toBe(2)
    expect(run.state()).toBe('{"CheckingPullRequestsAndStartingReadyTasks":"NoWakeDuringRound"}')
  })
})
