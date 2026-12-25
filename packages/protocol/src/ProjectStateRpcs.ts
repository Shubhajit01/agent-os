import { HistoryEntry, ProjectId, SchedulerStatus } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// The local GUI follows the Core state as it changes (docs/plans/local-gui.md, D6). Handlers: the
// `state` feature, fed by `ProjectStateStore.applyChange`. Not served yet.

/**
 * One change was applied to a project's state. The GUI and the desktop alerts get its attention
 * level from `attentionLevelOfChange(entry.change)`.
 */
export const ProjectChangeApplied = Schema.TaggedStruct("ProjectChangeApplied", {
  project: ProjectId,
  entry: HistoryEntry,
})

/** A project's scheduler paused or resumed, or its attempts in flight changed. */
export const SchedulerStatusChanged = Schema.TaggedStruct("SchedulerStatusChanged", {
  project: ProjectId,
  status: SchedulerStatus,
})

/** What `daemon.watch` sends. The GUI reloads only what an event touches. */
export const DaemonEvent = Schema.Union([ProjectChangeApplied, SchedulerStatusChanged])
export type DaemonEvent = typeof DaemonEvent.Type

export const ProjectStateRpcs = RpcGroup.make(
  /**
   * Every event of every project, from now on, until the caller closes the stream. No replay: on
   * connect the GUI loads the state with the list RPCs, then applies the events. Named `daemon.`
   * because it carries all projects and the scheduler.
   */
  Rpc.make("daemon.watch", { success: DaemonEvent, error: ApiError, stream: true }),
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
)
