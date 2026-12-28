import {
  type AppRunEnd,
  type AppRunOutput,
  type AppRunStatus,
  MAX_OUTPUT_BYTES,
  type ProjectCommand,
  type ProjectId,
  ProjectNotFound,
} from "@agent-os/domain"
import {
  DateTime,
  Deferred,
  Duration,
  Effect,
  Fiber,
  FiberMap,
  Layer,
  Option,
  PubSub,
  Semaphore,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { DaemonEvents } from "../../state/index.ts"
import { AppRunCommands } from "../AppRunCommands.ts"
import { AppRuns } from "../AppRuns.ts"
import { AppAlreadyRunning, NoConfirmedAppRunCommand } from "../Errors.ts"
import { ProjectRegistry } from "../ProjectRegistry.ts"
import { findLocalAddress } from "./findLocalAddress.ts"

/** A command that ignores the polite signal is killed after this time. */
const TIME_TO_STOP = Duration.seconds(3)

/** A process that the command left behind can hold the output open after the command ended. */
const TIME_FOR_THE_LAST_OUTPUT = Duration.seconds(1)

/** A signal ended the command, so it has no exit code of its own. */
const EXIT_CODE_AFTER_A_SIGNAL = -1

/** The end of what a run printed so far. `printedLength` counts all that it ever printed. */
interface OutputSoFar {
  readonly end: string
  readonly printedLength: number
  readonly runEnded: boolean
}

/** The last run of one project. It stays after its end, until the next start. */
interface LastRun {
  readonly project: ProjectId
  readonly command: ProjectCommand
  readonly since: DateTime.Utc
  address: string | undefined
  lastEnd: AppRunEnd | undefined
  output: OutputSoFar
  /** Gives a new watcher the output so far, then each change. A slow watcher skips to the newest. */
  readonly outputChanges: PubSub.PubSub<OutputSoFar>
}

const statusOfRun = (run: LastRun | undefined): AppRunStatus => {
  if (run === undefined) return { _tag: "NotRunning" }
  if (run.lastEnd !== undefined) return { _tag: "NotRunning", lastEnd: run.lastEnd }
  return {
    _tag: "Running",
    command: run.command,
    since: run.since,
    ...(run.address === undefined ? {} : { address: run.address }),
  }
}

/** The text of each change that the watcher did not get yet. */
const newTextOfEachChange = (changes: Stream.Stream<OutputSoFar>): Stream.Stream<AppRunOutput> =>
  changes.pipe(
    Stream.takeUntil((output) => output.runEnded),
    Stream.mapAccum(
      () => 0,
      (givenLength, { end, printedLength }) => {
        const newLength = Math.min(printedLength - givenLength, end.length)
        return [printedLength, newLength === 0 ? [] : [{ text: end.slice(-newLength) }]]
      },
    ),
  )

/**
 * `AppRuns` with the shell of the platform, in daemon memory. Each run is a fiber of one
 * `FiberMap`: to interrupt it stops the command and every process that it started, and the end of
 * the daemon interrupts all.
 * Needs `AppRunCommands`, `ProjectRegistry`, `DaemonEvents` and `ChildProcessSpawner`.
 */
export const AppRunsLive = Layer.effect(
  AppRuns,
  Effect.gen(function* () {
    const commands = yield* AppRunCommands
    const registry = yield* ProjectRegistry
    const daemonEvents = yield* DaemonEvents
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const runs = yield* FiberMap.make<ProjectId>()
    const lastRuns = new Map<ProjectId, LastRun>()
    const oneStartOrStopAtATime = yield* Semaphore.make(1)

    const announceStatus = (run: LastRun) =>
      daemonEvents.publish({
        _tag: "AppRunChanged",
        project: run.project,
        status: statusOfRun(run),
      })

    const changeOutput = (run: LastRun, output: OutputSoFar) =>
      Effect.suspend(() => {
        run.output = output
        return PubSub.publish(run.outputChanges, output)
      })

    const keepOutput = (run: LastRun, text: string) =>
      Effect.gen(function* () {
        yield* changeOutput(run, {
          end: (run.output.end + text).slice(-MAX_OUTPUT_BYTES),
          printedLength: run.output.printedLength + text.length,
          runEnded: false,
        })
        if (run.address !== undefined) return
        run.address = findLocalAddress(run.output.end)
        if (run.address !== undefined) yield* announceStatus(run)
      })

    const endRun = (run: LastRun, lastEnd: AppRunEnd) =>
      Effect.gen(function* () {
        run.lastEnd = lastEnd
        yield* changeOutput(run, { ...run.output, runEnded: true })
        yield* announceStatus(run)
      })

    /** Ends when the command ends. An interrupt stops the command first. */
    const runUntilItEnds = (run: LastRun, folder: string, started: Deferred.Deferred<void>) =>
      Effect.gen(function* () {
        const running = yield* spawner.spawn(
          ChildProcess.make(run.command, {
            shell: true,
            cwd: folder,
            stdin: "ignore",
            extendEnv: true,
            forceKillAfter: TIME_TO_STOP,
          }),
        )
        const keepingOutput = yield* Effect.forkScoped(
          Stream.runForEach(Stream.decodeText(running.all), (text) => keepOutput(run, text)),
        )
        yield* announceStatus(run)
        yield* Deferred.succeed(started, undefined)
        const exitCode = yield* running.exitCode.pipe(
          Effect.map(Number),
          Effect.orElseSucceed(() => EXIT_CODE_AFTER_A_SIGNAL),
        )
        yield* Effect.ignore(Effect.timeout(Fiber.join(keepingOutput), TIME_FOR_THE_LAST_OUTPUT))
        return { _tag: "EndedWithCode", exitCode } satisfies AppRunEnd
      }).pipe(
        Effect.scoped,
        Effect.catch((error) =>
          Effect.succeed({ _tag: "DidNotStart", problem: error.message } satisfies AppRunEnd),
        ),
        Effect.flatMap((lastEnd) => endRun(run, lastEnd)),
        Effect.onInterrupt(() => endRun(run, { _tag: "StoppedByUser" })),
        Effect.ensuring(Deferred.succeed(started, undefined)),
      )

    const folderOf = (project: ProjectId) =>
      Effect.gen(function* () {
        const listed = (yield* registry.list).find(({ record }) => record.id === project)
        return listed === undefined ? yield* new ProjectNotFound({ project }) : listed.record.repo
      })

    const startConfirmedCommand = (project: ProjectId) =>
      Effect.gen(function* () {
        const folder = yield* folderOf(project)
        const command = yield* commands.confirmedCommandOf(project)
        if (Option.isNone(command)) return yield* new NoConfirmedAppRunCommand({ project })
        const before = lastRuns.get(project)
        if (before !== undefined && before.lastEnd === undefined) {
          return yield* new AppAlreadyRunning({ project })
        }
        const run: LastRun = {
          project,
          command: command.value,
          since: yield* DateTime.now,
          address: undefined,
          lastEnd: undefined,
          output: { end: "", printedLength: 0, runEnded: false },
          outputChanges: yield* PubSub.sliding<OutputSoFar>({ capacity: 1, replay: 1 }),
        }
        yield* PubSub.publish(run.outputChanges, run.output)
        lastRuns.set(project, run)
        const started = yield* Deferred.make<void>()
        yield* FiberMap.run(runs, project, runUntilItEnds(run, folder, started))
        yield* Deferred.await(started)
      })

    return AppRuns.of({
      start: (project) => oneStartOrStopAtATime.withPermit(startConfirmedCommand(project)),
      stop: (project) => oneStartOrStopAtATime.withPermit(FiberMap.remove(runs, project)),
      statusOf: (project) => Effect.sync(() => statusOfRun(lastRuns.get(project))),
      watchOutput: (project) =>
        Stream.suspend(() => {
          const run = lastRuns.get(project)
          return run === undefined
            ? Stream.empty
            : newTextOfEachChange(Stream.fromPubSub(run.outputChanges))
        }),
    })
  }),
)
