import type {
  Agent,
  AgentLaunch,
  AgentName,
  DeviceSettings,
  Discussion,
  DiscussionAnswer,
  DiscussionId,
  ForgeStatus,
  ProjectId,
  RefinementTurn,
  Requirement,
  RequirementDetail,
  RequirementId,
  RequirementMessage,
  RequirementMessageText,
  RequirementText,
  SchedulerStatus,
  SettingKey,
  Task,
  TaskId,
  TaskInList,
} from "@agent-os/domain"
import type {
  ApiError,
  DaemonStatus,
  DiscardedWork,
  ForgeRepoNameTaken,
  ForgeTarget,
  ProjectSummary,
  RunLogLine,
  ToolCheck,
} from "@agent-os/protocol"
import { Context, type Effect, type Redacted, Schema, type Stream } from "effect"

/** No daemon answers on the socket. `agent-os daemon start` fixes it. */
export class DaemonNotRunning extends Schema.TaggedError<DaemonNotRunning>()("DaemonNotRunning", {
  socketPath: Schema.String,
}) {}

/** A daemon answers on the socket, but the call failed (bad frame, closed early, timeout). */
export class DaemonUnreachable extends Schema.TaggedError<DaemonUnreachable>()(
  "DaemonUnreachable",
  { socketPath: Schema.String, message: Schema.String },
) {}

export type DaemonCallError = DaemonNotRunning | DaemonUnreachable

/**
 * The CLI's view of the local daemon, over `<home>/daemon.sock`. Journey steps 2 and 11.
 * Layers are named by transport: `DaemonClientUnixSocket` (Unix socket, CLI) now;
 * `DaemonClientWebSocket` (local GUI) and `DaemonClientWebRtc` (Phase 2) later.
 */
export class DaemonClient extends Context.Service<
  DaemonClient,
  {
    /** True when a daemon answers on the socket. Never fails. */
    readonly isRunning: Effect.Effect<boolean>
    readonly status: Effect.Effect<DaemonStatus, DaemonCallError>
    readonly doctor: Effect.Effect<ReadonlyArray<ToolCheck>, DaemonCallError>
    /**
     * Asks the daemon to stop and waits until it has exited: the socket no longer answers, and its
     * pid file names no live process (the file goes last, after the attempts stop). Then a new
     * daemon can start. A daemon that is already stopping (another command asked) is waited for,
     * and no daemon at all is no error.
     */
    readonly shutdown: Effect.Effect<void, DaemonCallError>
    /**
     * Connects the device to a forge (slice 2). `ApiError` carries the daemon error tag as
     * `code`. Managed setup can pull an image, so its time limit is long.
     */
    readonly forgeSetup: (input: {
      readonly provider: "gitea"
      readonly target: ForgeTarget
    }) => Effect.Effect<ForgeStatus, DaemonCallError | ApiError>
    readonly forgeStatus: Effect.Effect<ForgeStatus, DaemonCallError | ApiError>
    readonly forgeDisconnect: Effect.Effect<void, DaemonCallError | ApiError>
    /**
     * `agent-os init` (slice 3). `path` is absolute. A taken forge repo name is
     * `ForgeRepoNameTaken` with a suggested free name; the CLI asks and calls again. Init can
     * make a repo and push, so its time limit is long.
     */
    readonly projectInit: (input: {
      readonly path: string
      readonly name?: string
      readonly forgeRepo?: string
    }) => Effect.Effect<typeof ProjectSummary.Type, DaemonCallError | ApiError | ForgeRepoNameTaken>
    readonly projectList: Effect.Effect<
      ReadonlyArray<typeof ProjectSummary.Type>,
      DaemonCallError | ApiError
    >
    readonly projectForget: (id: ProjectId) => Effect.Effect<void, DaemonCallError | ApiError>
    /**
     * `agent-os agent add` (slice 4): the daemon starts the adapter for the handshake.
     * `installAdapter`: the user agreed that Agent OS installs a preset's missing adapter first.
     */
    readonly agentAdd: (
      name: AgentName,
      launch: AgentLaunch | undefined,
      installAdapter?: boolean,
    ) => Effect.Effect<Agent, DaemonCallError | ApiError>
    readonly agentList: Effect.Effect<ReadonlyArray<Agent>, DaemonCallError | ApiError>
    readonly agentRemove: (name: AgentName) => Effect.Effect<void, DaemonCallError | ApiError>
    /** `agent-os req add` (slice 5). */
    readonly requirementAdd: (
      project: ProjectId,
      text: RequirementText,
    ) => Effect.Effect<Requirement, DaemonCallError | ApiError>
    /** `agent-os req change` (slice 8): a new draft that replaces `requirement`. */
    readonly requirementChange: (
      project: ProjectId,
      requirement: RequirementId,
      text: RequirementText,
    ) => Effect.Effect<Requirement, DaemonCallError | ApiError>
    /** `agent-os req cancel` (slice 8). */
    readonly requirementCancel: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<DiscardedWork, DaemonCallError | ApiError>
    readonly requirementList: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<Requirement>, DaemonCallError | ApiError>
    readonly requirementGet: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<RequirementDetail, DaemonCallError | ApiError>
    /** `agent-os req chat` and the first turn of `req add` (slice 5b): one refinement turn. */
    readonly requirementChat: (
      project: ProjectId,
      requirement: RequirementId,
      text: RequirementMessageText,
    ) => Effect.Effect<RefinementTurn, DaemonCallError | ApiError>
    /** `agent-os req log`: the refinement chat, oldest first. */
    readonly requirementMessages: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<ReadonlyArray<RequirementMessage>, DaemonCallError | ApiError>
    /** `agent-os req lock`. */
    readonly requirementLock: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<Requirement, DaemonCallError | ApiError>
    /** `agent-os req plan` (slice 6a): an agent plans a locked requirement into tasks. */
    readonly requirementPlan: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<ReadonlyArray<Task>, DaemonCallError | ApiError>
    /** `agent-os tasks`: every task of the project, oldest first. */
    readonly taskList: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<TaskInList>, DaemonCallError | ApiError>
    /** `agent-os scheduler status` (slice 6b). */
    readonly schedulerStatus: (
      project: ProjectId,
    ) => Effect.Effect<SchedulerStatus, DaemonCallError | ApiError>
    /** `agent-os scheduler pause`: a safety stop; attempts in flight are released. */
    readonly schedulerPause: (
      project: ProjectId,
    ) => Effect.Effect<SchedulerStatus, DaemonCallError | ApiError>
    /** `agent-os scheduler resume`. */
    readonly schedulerResume: (
      project: ProjectId,
    ) => Effect.Effect<SchedulerStatus, DaemonCallError | ApiError>
    /** `agent-os git-credential`: forge access for one git call of a task's work tree. */
    readonly gitCredential: (
      project: ProjectId,
      task: TaskId,
      host: string,
    ) => Effect.Effect<
      { readonly username: string; readonly password: Redacted.Redacted<string> },
      DaemonCallError | ApiError
    >
    /** `agent-os settings`. */
    readonly settingsGet: Effect.Effect<DeviceSettings, DaemonCallError | ApiError>
    /** `agent-os settings set <key> <value>`. */
    readonly settingsSet: (
      key: SettingKey,
      value: string,
    ) => Effect.Effect<DeviceSettings, DaemonCallError | ApiError>
    /** `agent-os logs <task>`: the attempt's lines, live until the attempt ends. */
    readonly taskLogs: (
      project: ProjectId,
      task: TaskId,
      attempt: number | undefined,
    ) => Stream.Stream<typeof RunLogLine.Type, DaemonCallError | ApiError>
    /** `agent-os tasks retry <task>`: a failed task is planned again. */
    readonly taskRetry: (
      project: ProjectId,
      task: TaskId,
    ) => Effect.Effect<void, DaemonCallError | ApiError>
    /** `agent-os discuss`: the open questions. */
    readonly discussionList: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<Discussion>, DaemonCallError | ApiError>
    readonly discussionAnswer: (
      project: ProjectId,
      discussion: DiscussionId,
      answer: DiscussionAnswer,
    ) => Effect.Effect<Discussion, DaemonCallError | ApiError>
  }
>()("@agent-os/daemon/api/DaemonClient") {}
