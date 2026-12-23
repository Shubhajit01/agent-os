import type { Actor, Change, ProjectId, SchedulerStatus } from "@agent-os/domain"
import { Duration, Effect, Layer, Scope, Semaphore } from "effect"
import { ActorScope, Machine } from "effect-machine"
import { DeviceIdentity } from "../../device/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { PullRequestSync } from "../PullRequestSync.ts"
import { Scheduler } from "../Scheduler.ts"
import { TaskRunner } from "../TaskRunner.ts"
import { ReviewMachinesOfProjects } from "./ReviewMachine.ts"
import {
  AttemptsInFlight,
  claimAndStartReadyTasks,
  makeProjectRunMachine,
  ProjectRunEvent,
  type ProjectRunOptions,
} from "./SchedulerMachines.ts"

export { finalChange, MAX_ATTEMPTS, reasonOf } from "./SchedulerMachines.ts"

export interface SchedulerOptions {
  /** Ready tasks are also claimed this often with no wake. Default 30 s. */
  readonly interval?: Duration.Input
  /** Claim ready tasks by itself. Default true; tests of single rounds (`claimAndStartReadyTasks`) turn it off. */
  readonly claimsOnItsOwn?: boolean
  /** Start a review machine for each project (PRs, merges). Default true. */
  readonly checksPullRequestsOnItsOwn?: boolean
}

const spawnProjectRunActor = (machine: ReturnType<typeof makeProjectRunMachine>) =>
  Machine.spawn(machine)

type ProjectRunActor = Effect.Success<ReturnType<typeof spawnProjectRunActor>>

/**
 * `Scheduler` (docs/execution.md, D1, D6, D7): a thin wrapper around the project run
 * machine of `SchedulerMachines.ts`, which holds the logic and owns the attempt machines as
 * children, and its review machine (PRs and merges, the `PullRequestSync`) as a child. It starts one project run actor per project (each project of `ProjectRegistry`, and
 * a new one at its first `wake`), sends it `Wake`, `Pause` and `Resume`, and gives it the device:
 * the store, the settings and `TaskRunner`. Pause state is in memory: a daemon restart resumes.
 */
export const makeSchedulerLive = (options: SchedulerOptions = {}) =>
  Layer.effect(
    Scheduler,
    Effect.gen(function* () {
      const store = yield* ProjectStateStore
      const runner = yield* TaskRunner
      const pullRequestSync = yield* PullRequestSync
      const settings = yield* Settings
      const registry = yield* ProjectRegistry
      const actor: Actor = { kind: "daemon", id: (yield* DeviceIdentity).deviceId }
      const actorsScope = yield* Scope.fork(yield* Scope.Scope)
      const attemptsInFlight = new AttemptsInFlight()
      const reviewMachines = new ReviewMachinesOfProjects()
      // Added after `actorsScope`, so it runs first at a daemon stop: the actors still run and
      // release their tasks.
      yield* Effect.addFinalizer(() => attemptsInFlight.stopEveryAttemptAndWait())
      const oneClaimRoundAtATime = yield* Semaphore.make(1)
      const oneNewProjectAtATime = yield* Semaphore.make(1)
      const projectRunActors = new Map<ProjectId, ProjectRunActor>()

      const projectRunOptionsOf = (project: ProjectId): ProjectRunOptions => ({
        project,
        attemptsInFlight,
        claimSteps: {
          expireStaleClaims: store.releaseTasksWithExpiredClaims(project),
          readyTasks: store.readyTasks(project),
          parallelAttempts: Effect.map(settings.get, (current) => current["execution.parallel"]),
          claim: (task) =>
            Effect.flatMap(settings.get, (current) =>
              Effect.option(
                store.claim(project, task.id, Duration.seconds(current["execution.leaseSeconds"])),
              ),
            ),
        },
        attemptSteps: {
          runAttempt: (task) => runner.runAttempt(project, task),
          applyChange: (change: Change) =>
            store
              .applyChange(project, change, actor)
              .pipe(
                Effect.catch((error) =>
                  Effect.logWarning(`scheduler: ${change.type} not applied`, error),
                ),
              ),
        },
        sendToProject: (event) => sendToProject(project, event),
        oneClaimRoundAtATime: oneClaimRoundAtATime.withPermits(1),
        interval: options.interval ?? Duration.seconds(30),
        claimsOnItsOwn: options.claimsOnItsOwn !== false,
        reviewMachines,
        reviewSteps: {
          syncPullRequests: pullRequestSync.syncPullRequestsOfProject(project),
          pollSeconds: Effect.map(settings.get, (current) => current["review.pollSeconds"]),
        },
        checksPullRequestsOnItsOwn: options.checksPullRequestsOnItsOwn !== false,
      })

      const projectRunActorOf = (project: ProjectId) =>
        oneNewProjectAtATime.withPermits(1)(
          Effect.gen(function* () {
            const known = projectRunActors.get(project)
            if (known !== undefined) return known
            const projectRunActor = yield* spawnProjectRunActor(
              makeProjectRunMachine(projectRunOptionsOf(project)),
            ).pipe(Effect.provideService(ActorScope, actorsScope))
            projectRunActors.set(project, projectRunActor)
            yield* projectRunActor.start
            return projectRunActor
          }),
        )

      const sendToProject = (project: ProjectId, event: typeof ProjectRunEvent.Type) =>
        Effect.flatMap(projectRunActorOf(project), (projectRunActor) =>
          Effect.asVoid(projectRunActor.call(event)),
        )

      const status = (project: ProjectId) =>
        Effect.gen(function* () {
          const state = yield* (yield* projectRunActorOf(project)).snapshot
          const parallel = yield* Effect.orElseSucceed(
            Effect.map(settings.get, (current) => current["execution.parallel"]),
            () => 0,
          )
          const review = yield* reviewMachines.reviewStatusOf(project)
          return {
            paused: state._tag === "Paused",
            ...(state._tag === "Paused" ? { reason: state.reason } : {}),
            parallel,
            inFlight: attemptsInFlight.of(project),
            ...(review === undefined ? {} : { review }),
          } satisfies SchedulerStatus
        })

      const claimAndStartReadyTasksOf = (project: ProjectId) =>
        Effect.gen(function* () {
          const projectRunActor = yield* projectRunActorOf(project)
          if ((yield* projectRunActor.snapshot)._tag === "Paused") return 0
          return yield* claimAndStartReadyTasks(projectRunOptionsOf(project), (id, machine) =>
            projectRunActor.system.spawn(id, machine),
          )
        })

      for (const known of yield* Effect.orElseSucceed(registry.list, () => [])) {
        yield* projectRunActorOf(known.record.id)
      }

      return Scheduler.of({
        wake: (project) => sendToProject(project, ProjectRunEvent.Wake),
        pause: (project, reason) =>
          Effect.andThen(
            sendToProject(project, ProjectRunEvent.Pause({ reason })),
            status(project),
          ),
        resume: (project) =>
          Effect.andThen(sendToProject(project, ProjectRunEvent.Resume), status(project)),
        status,
        claimAndStartReadyTasks: claimAndStartReadyTasksOf,
      })
    }),
  )

/** `Scheduler` that claims ready tasks at least every 30 s. */
export const SchedulerLive = makeSchedulerLive()
