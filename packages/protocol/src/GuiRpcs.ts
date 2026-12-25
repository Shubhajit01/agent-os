import {
  AttentionLevel,
  HistoryEntry,
  ProjectAppearance,
  ProjectId,
  RequirementId,
  SchedulerStatus,
  Task,
  TaskId,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"
import { DaemonServedRpcs } from "./DaemonRpcs.ts"
import { SetupRpcs } from "./SetupRpcs.ts"

// The local GUI (docs/plans/local-gui.md). Not served yet: the WebSocket server and the live
// Layers come in their own PRs.

/** One change was applied to a project's state. */
export const ProjectChangeApplied = Schema.TaggedStruct("ProjectChangeApplied", {
  project: ProjectId,
  entry: HistoryEntry,
  attention: AttentionLevel,
})

/** A project's scheduler paused or resumed, or its attempts in flight changed. */
export const SchedulerStatusChanged = Schema.TaggedStruct("SchedulerStatusChanged", {
  project: ProjectId,
  status: SchedulerStatus,
})

/** What `daemon.watch` sends. The GUI reloads only what an event touches. */
export const DaemonEvent = Schema.Union([ProjectChangeApplied, SchedulerStatusChanged])
export type DaemonEvent = typeof DaemonEvent.Type

/** One folder in the repo picker of "Add a project". */
export const FolderEntry = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  isGitRepo: Schema.Boolean,
})

export const FolderListing = Schema.Struct({
  /** The absolute path that was listed. */
  path: Schema.String,
  /** Not set at the root of the file system. */
  parent: Schema.optionalKey(Schema.String),
  folders: Schema.Array(FolderEntry),
})

export const GuiRpcs = RpcGroup.make(
  /**
   * Every event of every project, from now on, until the GUI closes the stream. No replay: on
   * connect the GUI loads the state with the list RPCs, then applies the events.
   */
  Rpc.make("daemon.watch", { success: DaemonEvent, error: ApiError, stream: true }),
  /**
   * The agent's text as it comes during the current chat turn of a draft, then the stream ends.
   * The stored chat stays the same: user messages and final replies only.
   */
  Rpc.make("requirement.watchReply", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: Schema.Struct({ text: Schema.String }),
    error: ApiError,
    stream: true,
  }),
  /** The Activity screen: history entries, newest first, older than `before` when it is set. */
  Rpc.make("project.history", {
    payload: {
      project: ProjectId,
      before: Schema.optionalKey(Schema.DateTimeUtcFromString),
      limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })),
    },
    success: Schema.Array(HistoryEntry),
    error: ApiError,
  }),
  /** Sets the icon and the color that the sidebar shows for a project. */
  Rpc.make("project.setAppearance", {
    payload: { project: ProjectId, appearance: ProjectAppearance },
    error: ApiError,
  }),
  /** One task, for the task panel when the GUI opens it from a link. */
  Rpc.make("task.get", {
    payload: { project: ProjectId, task: TaskId },
    success: Task,
    error: ApiError,
  }),
  /** Read-only: the folders in `path` and which of them are git repos. No files, no hidden folders. */
  Rpc.make("device.listFolders", {
    payload: { path: Schema.String },
    success: FolderListing,
    error: ApiError,
  }),
)

/**
 * What the GUI may call over the WebSocket: what the daemon serves, less the forge token
 * (`task.gitCredential`, for git only) and `daemon.shutdown`, plus the GUI and setup RPCs.
 */
export class DaemonGuiRpcs extends DaemonServedRpcs.omit(
  "task.gitCredential",
  "daemon.shutdown",
).merge(GuiRpcs, SetupRpcs) {}
