import { Schema } from "effect"
import { AppRunStatus } from "./AppRun.ts"
import { HistoryEntry } from "./Changes.ts"
import { ProjectId } from "./Ids.ts"
import { PlanningProgress } from "./Plan.ts"
import { SchedulerStatus } from "./Run.ts"

// What the daemon tells a watching GUI (docs/plans/local-gui.md, D6). Sent by `daemon.watch`.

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

/**
 * A task's agent asked the user for a tool call, or a waiting request ended (answered, or its
 * attempt stopped). It blocks work: the GUI shows it under Needs you and as a desktop alert.
 */
export const PermissionRequestsChanged = Schema.TaggedStruct("PermissionRequestsChanged", {
  project: ProjectId,
})

/** The user's rules or the autonomy level of a project changed (an answer, a revoke, a level). */
export const PermissionSettingsChanged = Schema.TaggedStruct("PermissionSettingsChanged", {
  project: ProjectId,
})

/** A project was added, forgotten or got a new icon or color: the project list changed. */
export const ProjectListChanged = Schema.TaggedStruct("ProjectListChanged", {
  project: ProjectId,
})

/** An agent of the project used more tokens or money. It comes again and again while the agent works. */
export const SpendingChanged = Schema.TaggedStruct("SpendingChanged", {
  project: ProjectId,
})

/** The agent started to plan a requirement, or its plan ended: with tasks, or with an error. */
export const PlanningProgressChanged = Schema.TaggedStruct("PlanningProgressChanged", {
  project: ProjectId,
  progress: PlanningProgress,
})

/**
 * The app of a project started, printed its web address, or ended, or the user saved or cleared
 * its command.
 */
export const AppRunChanged = Schema.TaggedStruct("AppRunChanged", {
  project: ProjectId,
  status: AppRunStatus,
})

/**
 * The user's folder has the merged code now. Its files can name another command to start the app.
 */
export const MergedCodeInFolder = Schema.TaggedStruct("MergedCodeInFolder", {
  project: ProjectId,
})

/** The chat of a project has a new message. */
export const ProjectChatChanged = Schema.TaggedStruct("ProjectChatChanged", {
  project: ProjectId,
})

/** What `daemon.watch` sends. The GUI reloads only what an event touches. */
export const DaemonEvent = Schema.Union([
  ProjectChangeApplied,
  SchedulerStatusChanged,
  PermissionRequestsChanged,
  PermissionSettingsChanged,
  ProjectListChanged,
  SpendingChanged,
  PlanningProgressChanged,
  AppRunChanged,
  MergedCodeInFolder,
  ProjectChatChanged,
])
export type DaemonEvent = typeof DaemonEvent.Type
