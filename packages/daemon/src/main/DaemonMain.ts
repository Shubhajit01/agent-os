import { RUN_LOG_KEPT_FOR_DAYS } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { Cause, Duration, Effect, Layer, Runtime, Schedule, Schema } from "effect"
import {
  AgentAdaptersBun,
  AgentRuntimeAcp,
  AgentsSqlite,
  RunLog,
  RunLogFile,
} from "../agent/index.ts"
import {
  DesktopAlerts,
  DesktopAlertsLive,
  makeDesktopNotifierSystemCommand,
} from "../alerts/index.ts"
import {
  ProjectAnnouncements,
  ProjectAnnouncementsLive,
  ProjectChatLive,
  ProjectChatStoreSqlite,
  ProjectChatToolsLive,
  ProposalCardsLive,
} from "../chat/index.ts"
import {
  DeviceGuard,
  DeviceGuardLive,
  DeviceIdentity,
  DeviceIdentitySqlite,
  FolderBrowserLive,
  GuiSetupLive,
  Home,
  HomeAt,
  HomeLive,
  SetupDaemonFolder,
  SetupDaemonFolderLive,
} from "../device/index.ts"
import {
  PullRequestSyncLive,
  SchedulerLive,
  TaskRunnerLive,
  TaskWorktreesLive,
} from "../execution/index.ts"
import { ForgeConnector, ForgeLive } from "../forge/index.ts"
import {
  type GuiHandover,
  GuiHandoverFromProcessEnvironment,
  GuiSignInMemory,
} from "../gui/index.ts"
import { IdGeneratorLive } from "../ids/index.ts"
import {
  DaemonProcess,
  type DaemonRunEnding,
  Lifecycle,
  LifecycleLive,
  makeDaemonProcessLive,
  selfCommand,
  ToolProbeLive,
} from "../lifecycle/index.ts"
import {
  DaemonLogFile,
  DaemonLoggerToFile,
  DaemonLoggerToStdout,
  deleteOldLogEntriesEachMinute,
  logProjectEventsWhileTheDaemonRuns,
} from "../log/index.ts"
import { PermissionsSqlite } from "../permission/index.ts"
import { ChangeManagerLive, PlannerAgent, PlanningLive } from "../planning/index.ts"
import { getMergedCodeOfDoneTasksWhileTheDaemonRuns, ProjectLive } from "../project/index.ts"
import {
  DiscussionsLive,
  RequirementChatSessionsSqlite,
  RequirementRefinementLive,
  RequirementsLive,
} from "../requirement/index.ts"
import {
  DaemonServerUnixSocket,
  DaemonServerWebSocket,
  GuiHttpServerBun,
  GuiOriginFromHttpServer,
  SetupDaemonServerUnixSocket,
  SetupDaemonServerWebSocket,
} from "../rpc/index.ts"
import { SettingsSqlite } from "../settings/index.ts"
import { GitInstallerLive, SetupInstallerLive } from "../setup/index.ts"
import { SpendingSqlite } from "../spending/index.ts"
import { ProjectStateStoreSqlite, StateDatabaseSqlite } from "../state/index.ts"
import { VERSION } from "../version.ts"

/**
 * `LifecycleLive` that has taken the single-instance lock. It is built before the state database
 * opens, so a second daemon on the same home stops here: it migrates nothing and releases no task.
 */
const LifecycleWithSingleInstanceLock = Layer.effectDiscard(
  Effect.flatMap(Lifecycle, (lifecycle) => lifecycle.acquire),
).pipe(Layer.provideMerge(LifecycleLive))

/**
 * The platform services of slice 1, the forge services of slice 2, the project services of
 * slice 3, the agents of slice 4, the requirement services of slices 5 and 5b, the planning of
 * slice 6a, the task runs of slice 6b (the `Scheduler` starts its loops when built) and the PRs
 * and merges of slice 7 (`PullRequestSyncLive`) and the desktop alerts of the GUI plan, for a given
 * Home.
 * The device guard goes first: nothing else is built (and nothing writes to home)
 * until `ensureReady` passes. Then this daemon takes the single-instance lock. Then the state
 * database opens (and migrates) once; every Layer
 * that keeps state on the device uses it, the Core state `ProjectStateStore` too.
 */
export const PlatformLive = Layer.unwrap(
  Effect.gen(function* () {
    const guard = yield* DeviceGuard
    yield* guard.ensureReady
    const base = Layer.mergeAll(DeviceIdentitySqlite, ToolProbeLive, FolderBrowserLive).pipe(
      Layer.provideMerge(AgentAdaptersBun),
      Layer.provideMerge(IdGeneratorLive),
      Layer.provideMerge(StateDatabaseSqlite),
      Layer.provideMerge(LifecycleWithSingleInstanceLock),
    )
    const useCases = Layer.mergeAll(
      RequirementsLive,
      DiscussionsLive,
      RequirementRefinementLive.pipe(Layer.provide(RequirementChatSessionsSqlite)),
      PlanningLive.pipe(Layer.provide(PlannerAgent)),
      SchedulerLive.pipe(
        Layer.provideMerge(PullRequestSyncLive),
        Layer.provideMerge(TaskRunnerLive),
        Layer.provide(TaskWorktreesLive),
        Layer.provideMerge(RunLogFile),
      ),
      DesktopAlertsLive.pipe(Layer.provide(makeDesktopNotifierSystemCommand())),
      SetupInstallerLive.pipe(Layer.provide(GitInstallerLive)),
    )
    const projectChat = Layer.mergeAll(ProjectChatLive, ProjectAnnouncementsLive).pipe(
      Layer.provide(ProjectChatToolsLive),
      Layer.provideMerge(ProposalCardsLive),
      Layer.provide(ProjectChatStoreSqlite),
    )
    return projectChat.pipe(
      Layer.provideMerge(useCases),
      Layer.provideMerge(ChangeManagerLive),
      Layer.provideMerge(SettingsSqlite),
      Layer.provideMerge(PermissionsSqlite),
      Layer.provideMerge(SpendingSqlite),
      Layer.provideMerge(AgentsSqlite),
      Layer.provideMerge(AgentRuntimeAcp),
      Layer.provideMerge(ProjectLive),
      Layer.provideMerge(ForgeLive),
      Layer.provideMerge(ProjectStateStoreSqlite),
      Layer.provideMerge(base),
    )
  }),
).pipe(Layer.provideMerge(DeviceGuardLive))

/** D8: run logs older than `RUN_LOG_KEPT_FOR_DAYS` go, at start and then each day. */
const pruneOldRunLogsEachDay = Effect.flatMap(RunLog, (runLog) =>
  runLog.prune(Duration.days(RUN_LOG_KEPT_FOR_DAYS)).pipe(Effect.repeat(Schedule.spaced("1 day"))),
)

/** The daemon's log in the home folder, and the logger that writes to it. */
const DaemonLogLive = DaemonLoggerToFile.pipe(
  Layer.provideMerge(DaemonLogFile),
  Layer.provide(DeviceGuardLive),
)

/**
 * The GUI server (on `127.0.0.1`, a free port) and the sign-in codes and sessions. Both
 * transports share them: the Unix socket makes sign-in links, the WebSocket checks them.
 */
const GuiServicesLive = Layer.mergeAll(GuiSignInMemory, GuiOriginFromHttpServer).pipe(
  Layer.provideMerge(GuiHttpServerBun),
)

/**
 * Runs the servers until `daemon.shutdown`, `daemon.restartInNewProcess`, SIGINT or SIGTERM, and says which
 * one ended the run. Needs Home, the Bun services and the GUI services (`GuiServicesLive`), which
 * can outlive it.
 */
const runServersUntilTheRunEnds = Effect.gen(function* () {
  const home = yield* Home
  const device = yield* DeviceIdentity
  const lifecycle = yield* Lifecycle
  const forge = yield* ForgeConnector
  yield* Effect.logInfo(
    `agent-os daemon ${VERSION} on ${home.socketPath} (${device.name}, ${device.deviceId})`,
  )
  yield* Effect.forkScoped(deleteOldLogEntriesEachMinute)
  yield* Effect.forkScoped(logProjectEventsWhileTheDaemonRuns)
  yield* Effect.forkScoped(getMergedCodeOfDoneTasksWhileTheDaemonRuns)
  // Start the managed local forge in the background: the daemon never waits for it.
  yield* Effect.forkScoped(forge.startConnectedForge)
  yield* Effect.forkScoped(pruneOldRunLogsEachDay)
  yield* Effect.forkScoped((yield* DesktopAlerts).showAlertsWhileTheDaemonRuns)
  yield* Effect.forkScoped((yield* ProjectAnnouncements).announceWhileTheDaemonRuns)
  const ending = yield* lifecycle.awaitEndOfRun
  yield* Effect.logInfo(
    ending._tag === "RestartAsked" ? "agent-os daemon restarting" : "agent-os daemon stopping",
  )
  return ending
}).pipe(
  Effect.scoped,
  Effect.provide(
    Layer.mergeAll(DaemonServerUnixSocket, DaemonServerWebSocket).pipe(
      Layer.provideMerge(PlatformLive),
    ),
  ),
)

/** The log is around every service, so what they log while they start and stop is in it too. */
const serveFullDaemonOnce = runServersUntilTheRunEnds.pipe(Effect.provide(DaemonLogLive))

/**
 * Runs the servers until `daemon.shutdown`, `daemon.restartInNewProcess`, SIGINT or SIGTERM, and
 * says which one ended the run. The GUI port is free again when it returns. Needs Home and the Bun
 * services.
 */
export const serveDaemon = serveFullDaemonOnce.pipe(Effect.provide(GuiServicesLive))

/**
 * The setup daemon's own lock and socket, in its private temp folder (D7). `GuiSetup` and the
 * device guard use the real `Home`, from outside.
 */
const SetupDaemonLive = Layer.unwrap(
  Effect.gen(function* () {
    const folder = yield* SetupDaemonFolder
    yield* folder.prepare
    const setupDaemonHome = HomeAt(folder.path)
    return Layer.mergeAll(
      SetupDaemonServerUnixSocket.pipe(Layer.provide(setupDaemonHome)),
      SetupDaemonServerWebSocket,
    ).pipe(
      Layer.provideMerge(Layer.mergeAll(GuiSetupLive, ToolProbeLive)),
      Layer.provideMerge(AgentAdaptersBun),
      Layer.provideMerge(DeviceGuardLive),
      Layer.provideMerge(LifecycleWithSingleInstanceLock.pipe(Layer.provide(setupDaemonHome))),
    )
  }),
).pipe(Layer.provideMerge(SetupDaemonFolderLive))

/**
 * A daemon in setup mode (D7): no state database, no forge, no agent. It serves only setup to the
 * GUI until `setup.accept` or a stop. Needs Home, the Bun services and the GUI services.
 */
const serveSetupDaemon = Effect.gen(function* () {
  const lifecycle = yield* Lifecycle
  const folder = yield* SetupDaemonFolder
  yield* Effect.logInfo(`agent-os daemon ${VERSION} in setup mode on ${folder.path}`)
  yield* lifecycle.awaitEndOfRun
  yield* Effect.logInfo("agent-os setup daemon stopping")
}).pipe(Effect.scoped, Effect.provide(SetupDaemonLive))

/** True when the home folder is made: the full daemon can start. */
const homeFolderIsReady = Effect.map(DeviceGuard, (guard) => guard.state).pipe(
  Effect.flatten,
  Effect.map((state) => state === "ready"),
  Effect.provide(DeviceGuardLive),
)

/**
 * The run loop. The home folder is ready: the full daemon. Not ready and `setup` not asked:
 * the full daemon, which stops with `HomeNotSetUp`. Not ready and `setup`: the setup daemon; after
 * it the home folder is checked again, and the full daemon starts in the same process when it is
 * ready. The GUI server and its sessions live for the whole process, so a GUI tab keeps its
 * session across the hand-over. Says what ended the run. Needs Home and the Bun services.
 */
export const serveDaemonWithSetupMode = (options: { readonly setup: boolean }) =>
  Effect.gen(function* () {
    if (options.setup && !(yield* homeFolderIsReady)) {
      yield* serveSetupDaemon
      if (!(yield* homeFolderIsReady)) return STOPPED_IN_SETUP_MODE
    }
    return yield* serveFullDaemonOnce
  }).pipe(Effect.provide(GuiServicesLive))

const STOPPED_IN_SETUP_MODE: DaemonRunEnding = { _tag: "StopAsked" }

/**
 * The log for what happens outside a run of the full daemon. The stdout of a process that ran the
 * setup is the log in the temp folder, so with a home folder the log is always the one in it.
 */
const DaemonLogOutsideARun = Layer.unwrap(
  homeFolderIsReady.pipe(
    Effect.orElseSucceed(() => false),
    Effect.map((isReady) => (isReady ? DaemonLogLive : DaemonLoggerToStdout)),
  ),
)

/**
 * The end of `daemon.restartInNewProcess`: starts a new daemon process from the program at this
 * process's path, so an update installed since the start loads. It gets the GUI port and the
 * handover code. Called after the run let go of its lock, socket and GUI port.
 */
const startTheNewDaemonProcess = (handover: GuiHandover) =>
  Effect.gen(function* () {
    const daemonProcess = yield* DaemonProcess
    const started = yield* daemonProcess.startWithGuiHandover(handover)
    yield* Effect.logInfo(`agent-os daemon started again in process ${started.pid}`)
  }).pipe(
    Effect.catch((error) => Effect.logError("agent-os daemon could not start again", error)),
    Effect.provide(
      makeDaemonProcessLive({ command: selfCommand(["daemon", "run"]) }).pipe(
        Layer.provide(Layer.mergeAll(DeviceGuardLive, SetupDaemonFolderLive)),
        Layer.merge(DaemonLogOutsideARun),
      ),
    ),
  )

/** The daemon stopped with an error that is in its log already, so `runMain` does not report it again. */
class DaemonStoppedWithError extends Schema.TaggedError<DaemonStoppedWithError>()(
  "DaemonStoppedWithError",
  {},
) {
  override readonly [Runtime.errorReported] = false
}

const logWhyTheDaemonStopped = <E>(cause: Cause.Cause<E>) =>
  Cause.hasInterruptsOnly(cause)
    ? Effect.interrupt
    : Effect.logError("agent-os daemon stopped with an error", cause).pipe(
        Effect.provide(DaemonLogOutsideARun),
        Effect.andThen(new DaemonStoppedWithError()),
      )

/**
 * `agent-os daemon run [--setup]`: Home from the environment, real platform. The handover of a
 * restart leaves the process environment first. After a restart ask, the new daemon process starts,
 * then this one exits.
 */
export const runDaemon = (options: { readonly setup: boolean }) =>
  Effect.gen(function* () {
    const ending = yield* serveDaemonWithSetupMode(options)
    if (ending._tag === "RestartAsked") yield* startTheNewDaemonProcess(ending.handover)
  }).pipe(
    Effect.catchCause(logWhyTheDaemonStopped),
    Effect.provide(
      Layer.mergeAll(
        HomeLive.pipe(Layer.provideMerge(BunServices.layer)),
        GuiHandoverFromProcessEnvironment,
        DaemonLoggerToStdout,
      ),
    ),
  )
