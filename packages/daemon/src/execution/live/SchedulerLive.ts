import {
  type Change,
  type Actor as ChangeAuthor,
  FinalTaskStatus,
  type ProjectId,
  type ReviewStatus,
  type SchedulerStatus,
  type Task,
  type TaskId,
  type TaskStatus,
  type UsageLimitWait,
} from "@agent-os/domain"
import {
  DateTime,
  Duration,
  Effect,
  Exit,
  FiberMap,
  FiberSet,
  Layer,
  Option,
  Scope,
  Semaphore,
} from "effect"
import { type Actor, createActor, fromPromise } from "xstate"
import type { AgentUsageLimitReached } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { DaemonEvents, ProjectStateStore } from "../../state/index.ts"
import { PullRequestSync } from "../PullRequestSync.ts"
import { Scheduler } from "../Scheduler.ts"
import { TaskRunner } from "../TaskRunner.ts"
import { TaskWorktrees } from "../TaskWorktrees.ts"
import { type ForgeCheck, projectRunMachine, type RoundResult } from "./ProjectRunMachine.ts"
import {
  type AttemptSteps,
  AttemptsInFlight,
  pausedByErrorOf,
  reasonOf,
  runAttemptToItsEnd,
} from "./TaskAttempts.ts"

export { finalChange, MAX_FAILED_ATTEMPTS, reasonOf } from "./TaskAttempts.ts"

export interface SchedulerOptions {
  /**
   * Start ready tasks in each round by itself. Default true; tests of single rounds turn it off
   * and call `claimAndStartReadyTasks`.
   */
  readonly claimsOnItsOwn?: boolean
  /** Check the PRs of each project in each round (open, merge). Default true. */
  readonly checksPullRequestsOnItsOwn?: boolean
  /** The wait for a usage limit is never shorter, also when the reset time has passed. */
  readonly shortestUsageLimitWait?: Duration.Input
}

/** The wait for a usage limit when the agent does not say when it resets. */
const USAGE_LIMIT_WAIT_WITHOUT_RESET_TIME = Duration.minutes(30)

/** No forge connection or token: the project pauses. Any other forge error waits a round. */
const FORGE_ACCESS_ERRORS = new Set(["ForgeNotConnected", "ForgeConnectionStoreError"])

/** The wait between rounds when `review.pollSeconds` cannot be read. */
const DEFAULT_SECONDS_BETWEEN_ROUNDS = 30

type ProjectRunActor = Actor<typeof projectRunMachine>

interface ProjectRun {
  readonly actor: ProjectRunActor
  /** The attempt fibers of the project, by task: a pause by the user interrupts them all. */
  readonly attempts: FiberMap.FiberMap<TaskId, void>
}

const reviewStatusOf = (actor: ProjectRunActor): ReviewStatus => {
  const snapshot = actor.getSnapshot()
  const context = snapshot.context
  if (snapshot.matches("Paused")) {
    return { _tag: "Paused", reason: context.pauseReason ?? { _tag: "PausedByUser" } }
  }
  if (snapshot.matches("CheckingPullRequestsAndStartingReadyTasks")) {
    return { _tag: "CheckingPullRequests" }
  }
  return context.forgeUnreachableReason === undefined
    ? { _tag: "WaitingForForgeChanges", secondsToNextCheck: context.secondsToNextRound }
    : {
        _tag: "ForgeUnreachable",
        reason: context.forgeUnreachableReason,
        secondsToNextTry: context.secondsToNextRound,
      }
}

const FINAL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set(FinalTaskStatus.literals)

/**
 * `Scheduler` (docs/execution.md, D1, D6, D7): one XState actor of `projectRunMachine` for each
 * project (each project of `ProjectRegistry`, and a new one at its first `wake`). This Layer gives
 * the machine its round (`checkPullRequestsThenStartReadyTasks`) and runs each attempt as a
 * background fiber. Pause state is in memory: a daemon restart resumes.
 */
export const makeSchedulerLive = (options: SchedulerOptions = {}) =>
  Layer.effect(
    Scheduler,
    Effect.gen(function* () {
      const store = yield* ProjectStateStore
      const runner = yield* TaskRunner
      const worktrees = yield* TaskWorktrees
      const pullRequestSync = yield* PullRequestSync
      const settings = yield* Settings
      const registry = yield* ProjectRegistry
      const daemonEvents = yield* DaemonEvents
      const author: ChangeAuthor = { kind: "daemon", id: (yield* DeviceIdentity).deviceId }
      const attemptsScope = yield* Scope.fork(yield* Scope.Scope)
      const runRoundAsPromise = yield* FiberSet.makeRuntimePromise()
      const runInBackground = yield* FiberSet.makeRuntime()
      const attemptsInFlight = new AttemptsInFlight()
      const oneRoundAtATime = yield* Semaphore.make(1)
      const oneNewProjectAtATime = yield* Semaphore.make(1)
      const projectRuns = new Map<ProjectId, ProjectRun>()
      const shortestUsageLimitWait = options.shortestUsageLimitWait ?? Duration.minutes(1)
      let usageLimitWait: UsageLimitWait | undefined

      const secondsBetweenRounds = Effect.orElseSucceed(
        Effect.map(settings.get, (current) => current["review.pollSeconds"]),
        () => DEFAULT_SECONDS_BETWEEN_ROUNDS,
      )

      const isPaused = (project: ProjectId) =>
        projectRuns.get(project)?.actor.getSnapshot().matches("Paused") ?? false

      const sendWhileActive = (project: ProjectId, event: Parameters<ProjectRunActor["send"]>[0]) =>
        Effect.sync(() => {
          const actor = projectRuns.get(project)?.actor
          if (actor?.getSnapshot().status === "active") actor.send(event)
        })

      const applyChange = (project: ProjectId, change: Change) =>
        store
          .applyChange(project, change, author)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning(`scheduler: ${change.type} not applied`, error),
            ),
          )

      const publishStatusOfEveryProject = Effect.suspend(() =>
        Effect.forEach([...projectRuns.keys()], publishStatus, { discard: true }),
      )

      /** The limit is of the account, so no project starts a task. The longest wait counts. */
      const waitUntilUsageLimitResets = ({ resetsAt }: AgentUsageLimitReached) =>
        Effect.gen(function* () {
          const now = yield* DateTime.now
          const triesAgainAt = [
            DateTime.addDuration(now, shortestUsageLimitWait),
            resetsAt ?? DateTime.addDuration(now, USAGE_LIMIT_WAIT_WITHOUT_RESET_TIME),
            ...(usageLimitWait === undefined ? [] : [usageLimitWait.triesAgainAt]),
          ].reduce(DateTime.max)
          usageLimitWait = { triesAgainAt }
          yield* publishStatusOfEveryProject
        })

      const endUsageLimitWait = Effect.suspend(() => {
        if (usageLimitWait === undefined) return Effect.void
        usageLimitWait = undefined
        return publishStatusOfEveryProject
      })

      const endUsageLimitWaitWhenItsTimeHasCome = Effect.gen(function* () {
        if (usageLimitWait === undefined) return
        if (DateTime.isLessThan(yield* DateTime.now, usageLimitWait.triesAgainAt)) return
        yield* endUsageLimitWait
      })

      const attemptStepsOf = (project: ProjectId): AttemptSteps => ({
        runAttempt: (task) =>
          isPaused(project)
            ? Effect.interrupt
            : Effect.andThen(
                pullRequestSync.reopenPullRequestOfRetriedTask(project, task),
                runner.runAttempt(project, task),
              ),
        applyChange: (change) => applyChange(project, change),
        forgetAttempt: (task) =>
          Effect.andThen(
            Effect.sync(() => attemptsInFlight.forget(task)),
            publishStatus(project),
          ),
        pauseProject: (reason) => sendWhileActive(project, { type: "DeviceProblem", reason }),
        waitUntilUsageLimitResets,
        wakeProject: sendWhileActive(project, { type: "Wake" }),
      })

      const startAttempt = (project: ProjectRun, projectId: ProjectId, task: Task) =>
        Effect.gen(function* () {
          attemptsInFlight.add(projectId, {
            task: task.id,
            attempt: task.attempts,
            since: yield* DateTime.now,
          })
          yield* publishStatus(projectId)
          yield* FiberMap.run(
            project.attempts,
            task.id,
            runAttemptToItsEnd(attemptStepsOf(projectId), task),
          )
        })

      const claimThenStartAttempt = (project: ProjectRun, projectId: ProjectId, task: Task) =>
        Effect.gen(function* () {
          const leaseSeconds = (yield* settings.get)["execution.leaseSeconds"]
          const claimed = yield* Effect.option(
            store.claim(projectId, task.id, Duration.seconds(leaseSeconds)),
          )
          if (Option.isNone(claimed)) return false
          yield* startAttempt(project, projectId, claimed.value)
          return true
        }).pipe(Effect.uninterruptible)

      /**
       * `releaseTasksWithExpiredClaims`, then claims ready tasks (R1 to R5) and starts an attempt
       * for each, while fewer than `execution.parallel` attempts run on this device. A task whose
       * claim expired while its attempt still runs (the computer slept) waits until that attempt
       * ends. Gives the count of attempts it started.
       */
      const claimAndStartReadyTasks = (projectId: ProjectId): Effect.Effect<number> =>
        Effect.gen(function* () {
          const project = yield* projectRunOf(projectId)
          if (isPaused(projectId)) return 0
          yield* endUsageLimitWaitWhenItsTimeHasCome
          if (usageLimitWait !== undefined) return 0
          yield* store.releaseTasksWithExpiredClaims(projectId)
          const parallelAttempts = (yield* settings.get)["execution.parallel"]
          let startedCount = 0
          for (const task of yield* store.readyTasks(projectId)) {
            if (attemptsInFlight.count >= parallelAttempts) break
            if (FiberMap.hasUnsafe(project.attempts, task.id)) continue
            if (yield* claimThenStartAttempt(project, projectId, task)) startedCount += 1
          }
          return startedCount
        }).pipe(
          Effect.catch((error) =>
            Effect.as(Effect.logWarning("scheduler: starting ready tasks failed", error), 0),
          ),
          oneRoundAtATime.withPermits(1),
        )

      /** One `PullRequestSync` round (docs/review.md), as what the forge said. */
      const checkPullRequests = (project: ProjectId) =>
        Effect.gen(function* () {
          const sync = yield* Effect.exit(pullRequestSync.syncPullRequestsOfProject(project))
          if (Exit.isSuccess(sync)) return { _tag: "Checked" } satisfies ForgeCheck
          const error = Exit.findErrorOption(sync)
          const reason = Option.isSome(error) ? reasonOf(error.value) : "the PR check stopped"
          if (Option.isSome(error) && FORGE_ACCESS_ERRORS.has(error.value._tag)) {
            return {
              _tag: "AccessLost",
              reason: pausedByErrorOf(error.value),
            } satisfies ForgeCheck
          }
          yield* Effect.logWarning(`review of ${project}: ${reason}`)
          return { _tag: "Unreachable", reason } satisfies ForgeCheck
        }).pipe(Effect.uninterruptible)

      const checkPullRequestsThenStartReadyTasks = (project: ProjectId) =>
        Effect.gen(function* () {
          const secondsToNextRound = yield* secondsBetweenRounds
          const forge: ForgeCheck =
            options.checksPullRequestsOnItsOwn === false
              ? { _tag: "Checked" }
              : yield* checkPullRequests(project)
          if (forge._tag !== "AccessLost" && options.claimsOnItsOwn !== false) {
            yield* claimAndStartReadyTasks(project)
          }
          return { forge, secondsToNextRound } satisfies RoundResult
        })

      const stopAttemptsWhoseAgentHasNotStarted = (
        project: ProjectId,
        attempts: ProjectRun["attempts"],
      ) =>
        Effect.gen(function* () {
          const claimedTasks = (yield* store.tasks(project)).filter(
            (task) => task.status === "claimed",
          )
          yield* Effect.forEach(claimedTasks, (task) => FiberMap.remove(attempts, task.id), {
            concurrency: "unbounded",
            discard: true,
          })
        }).pipe(
          Effect.catch((error) =>
            Effect.logWarning("scheduler: stopping attempts with no agent failed", error),
          ),
        )

      const machineOf = (project: ProjectId, attempts: ProjectRun["attempts"]) =>
        projectRunMachine.provide({
          actors: {
            checkPullRequestsThenStartReadyTasks: fromPromise(({ signal }) =>
              runRoundAsPromise(checkPullRequestsThenStartReadyTasks(project), { signal }),
            ),
          },
          actions: {
            stopAttemptsOfProject: () => {
              runInBackground(FiberMap.clear(attempts))
            },
            stopAttemptsWhoseAgentHasNotStarted: () => {
              runInBackground(stopAttemptsWhoseAgentHasNotStarted(project, attempts))
            },
          },
        })

      const projectRunOf = (project: ProjectId): Effect.Effect<ProjectRun> =>
        oneNewProjectAtATime.withPermits(1)(
          Effect.gen(function* () {
            const known = projectRuns.get(project)
            if (known !== undefined) return known
            const attempts = yield* FiberMap.make<TaskId, void>().pipe(Scope.provide(attemptsScope))
            const actor = createActor(machineOf(project, attempts), {
              input: { secondsToNextRound: yield* secondsBetweenRounds },
            })
            const projectRun = { actor, attempts }
            projectRuns.set(project, projectRun)
            publishStatusWhenMachineStateChanges(project, actor)
            actor.start()
            return projectRun
          }),
        )

      const send = (project: ProjectId, event: Parameters<ProjectRunActor["send"]>[0]) =>
        Effect.map(projectRunOf(project), ({ actor }) => actor.send(event))

      const status = (project: ProjectId) =>
        Effect.gen(function* () {
          const { actor } = yield* projectRunOf(project)
          const snapshot = actor.getSnapshot()
          const parallel = yield* Effect.orElseSucceed(
            Effect.map(settings.get, (current) => current["execution.parallel"]),
            () => 0,
          )
          return {
            paused: snapshot.matches("Paused"),
            ...(snapshot.matches("Paused")
              ? { reason: snapshot.context.pauseReason ?? { _tag: "PausedByUser" } }
              : {}),
            parallel,
            inFlight: attemptsInFlight.of(project),
            ...(usageLimitWait === undefined ? {} : { usageLimitWait }),
            review: reviewStatusOf(actor),
          } satisfies SchedulerStatus
        })

      /** Tells a watching GUI the project's status now (`SchedulerStatusChanged`). */
      const publishStatus = (project: ProjectId) =>
        Effect.flatMap(status(project), (current) =>
          daemonEvents.publish({ _tag: "SchedulerStatusChanged", project, status: current }),
        )

      /**
       * The machine pauses, resumes and records each round's review result, by a command or on its
       * own (a lost forge access). Each time that part of its state changes, a watching GUI gets
       * the status. The attempts in flight are published where they start and end.
       */
      const publishStatusWhenMachineStateChanges = (project: ProjectId, actor: ProjectRunActor) => {
        let lastPublishedMachineState = ""
        actor.subscribe((snapshot) => {
          const machineState = JSON.stringify({
            paused: snapshot.matches("Paused"),
            reason: snapshot.context.pauseReason,
            review: reviewStatusOf(actor),
          })
          if (machineState === lastPublishedMachineState) return
          lastPublishedMachineState = machineState
          runInBackground(publishStatus(project))
        })
      }

      // Added last, so it runs first at a daemon stop: no new round starts, then each attempt
      // stops and releases its task while the store is still open.
      yield* Effect.addFinalizer(() =>
        Effect.andThen(
          Effect.sync(() => {
            for (const { actor } of projectRuns.values()) actor.stop()
          }),
          Scope.close(attemptsScope, Exit.void),
        ),
      )

      const removeWorktreesOfEndedTasks = (project: ProjectId) =>
        Effect.gen(function* () {
          const tasks = yield* store.tasks(project)
          const endedTasks = tasks.filter((task) => FINAL_TASK_STATUSES.has(task.status))
          yield* worktrees.removeLeftoverWorktrees(
            project,
            endedTasks.map((task) => task.id),
          )
        })

      /** After a crash, before any round: the stopped daemon's claims go, then its work trees. */
      const recoverFromStoppedDaemon = (project: ProjectId) =>
        Effect.gen(function* () {
          yield* store.releaseTasksOfStoppedDaemon(project)
          yield* removeWorktreesOfEndedTasks(project)
        }).pipe(
          Effect.catch((error) =>
            Effect.logWarning("scheduler: recovery after a stopped daemon failed", error),
          ),
        )

      for (const known of yield* Effect.orElseSucceed(registry.list, () => [])) {
        yield* recoverFromStoppedDaemon(known.record.id)
        yield* projectRunOf(known.record.id)
      }

      return Scheduler.of({
        wake: (project) => Effect.asVoid(send(project, { type: "Wake" })),
        pause: (project) => Effect.andThen(send(project, { type: "Pause" }), status(project)),
        resume: (project) =>
          Effect.gen(function* () {
            yield* endUsageLimitWait
            yield* send(project, { type: "Resume" })
            return yield* status(project)
          }),
        status,
        claimAndStartReadyTasks,
      })
    }),
  )

/** `Scheduler` that runs a round for each project at least every `review.pollSeconds`. */
export const SchedulerLive = makeSchedulerLive()
