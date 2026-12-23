import { describe, expect, test } from "bun:test"
import type { ProjectId } from "@agent-os/domain"
import { Effect } from "effect"
import { Machine } from "effect-machine"
import { ForgeApiError, ForgeNotConnected } from "../../forge/index.ts"
import type { PullRequestSyncReport } from "../PullRequestSync.ts"
import {
  makeReviewMachine,
  ReviewEvent,
  ReviewMachinesOfProjects,
  type ReviewResultForScheduler,
  ReviewState,
} from "./ReviewMachine.ts"

const PROJECT = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId

const report = (changed: Partial<PullRequestSyncReport> = {}): PullRequestSyncReport => ({
  linkedPullRequests: 0,
  mergedPullRequests: 0,
  completedTasks: 0,
  updatedPullRequestBranches: 0,
  tasksSentBackToAgent: 0,
  failedTasks: 0,
  closedPullRequests: 0,
  ...changed,
})

type Round = Effect.Effect<PullRequestSyncReport, ForgeApiError | ForgeNotConnected>

/**
 * Runs a review machine whose rounds come from `rounds`, one per check (the last one repeats),
 * then `drive` with its actor. Gives the news for the parent, the rounds run and the last state.
 */
const runReviewMachine = (
  rounds: ReadonlyArray<Round>,
  drive: (actor: {
    readonly send: (event: typeof ReviewEvent.Type) => Effect.Effect<void>
    readonly waitFor: (state: { readonly _tag: string }) => Effect.Effect<unknown>
  }) => Effect.Effect<void>,
) => {
  const news: Array<ReviewResultForScheduler> = []
  let roundsRun = 0
  const machine = makeReviewMachine({
    project: PROJECT,
    syncPullRequests: Effect.suspend(() => {
      const round = rounds[Math.min(roundsRun, rounds.length - 1)] ?? Effect.succeed(report())
      roundsRun += 1
      return round
    }),
    pollSeconds: Effect.succeed(3600),
    tellProjectRun: (told) => Effect.sync(() => void news.push(told)),
  })
  return Effect.runPromise(
    Effect.scoped(
      Machine.scoped(
        Effect.gen(function* () {
          const actor = yield* Machine.spawn(machine)
          yield* actor.start
          yield* drive({
            send: (event) => actor.send(event),
            waitFor: (state) => Effect.orDie(actor.waitFor(state as typeof ReviewState.Type)),
          })
          return { news, roundsRun, state: (yield* actor.snapshot)._tag }
        }),
      ),
    ),
  )
}

describe("review machine", () => {
  test("it checks at start; changed tasks wake the parent; an ended attempt checks again", async () => {
    const result = await runReviewMachine(
      [Effect.succeed(report({ completedTasks: 1 })), Effect.succeed(report())],
      (actor) =>
        Effect.gen(function* () {
          yield* actor.waitFor(ReviewState.WaitingForForgeChanges({ secondsToNextCheck: 3600 }))
          yield* actor.send(ReviewEvent.CheckPullRequestsNow)
          yield* Effect.sleep("20 millis")
        }),
    )
    expect(result).toEqual({
      news: [{ _tag: "TasksChanged" }],
      roundsRun: 2,
      state: "WaitingForForgeChanges",
    })
  })

  test("a forge error waits and tries again; a lost forge access pauses the project", async () => {
    const result = await runReviewMachine(
      [
        Effect.fail(new ForgeApiError({ operation: "x", reason: "down", retryable: true })),
        Effect.fail(new ForgeNotConnected({})),
      ],
      (actor) =>
        Effect.gen(function* () {
          yield* Effect.sleep("20 millis")
          yield* actor.send(ReviewEvent.NextCheckIsDue)
          yield* Effect.sleep("20 millis")
        }),
    )
    expect(result.roundsRun).toBe(2)
    expect(result.state).toBe("Paused")
    expect(result.news).toMatchObject([{ _tag: "ForgeAccessLost" }])
  })

  test("a paused review checks nothing until it resumes: one round at start, one at resume", async () => {
    const result = await runReviewMachine([Effect.succeed(report())], (actor) =>
      Effect.gen(function* () {
        yield* Effect.sleep("20 millis")
        yield* actor.send(ReviewEvent.Pause({ reason: "the user paused" }))
        yield* actor.send(ReviewEvent.CheckPullRequestsNow)
        yield* actor.send(ReviewEvent.NextCheckIsDue)
        yield* Effect.sleep("20 millis")
        yield* actor.send(ReviewEvent.Resume)
        yield* Effect.sleep("20 millis")
      }),
    )
    expect(result).toEqual({ news: [], roundsRun: 2, state: "WaitingForForgeChanges" })
  })
})

describe("review machines of projects", () => {
  const reviewActorIn = (state: typeof ReviewState.Type) => ({
    send: () => Effect.void,
    snapshot: Effect.succeed(state),
  })

  test("the review status is the state of the project's review machine", async () => {
    const reviewMachines = new ReviewMachinesOfProjects()
    reviewMachines.add(
      PROJECT,
      reviewActorIn(ReviewState.ForgeUnreachable({ reason: "timeout", secondsToNextTry: 30 })),
    )
    expect(await Effect.runPromise(reviewMachines.reviewStatusOf(PROJECT))).toEqual({
      _tag: "ForgeUnreachable",
      reason: "timeout",
      secondsToNextTry: 30,
    })
  })

  test("a project with no review machine has no review status", async () => {
    const reviewMachines = new ReviewMachinesOfProjects()
    expect(await Effect.runPromise(reviewMachines.reviewStatusOf(PROJECT))).toBeUndefined()
  })
})
