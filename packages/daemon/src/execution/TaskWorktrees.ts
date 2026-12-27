import type { ProjectId, ProjectNotFound, Task, TaskId } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"
import type { ForgeAccessError } from "../forge/index.ts"
import type { GitError } from "../git/index.ts"
import type { StateError } from "../state/index.ts"

/** The work tree folder could not be cleared or made (a file error, or outside the home folder). */
export class TaskWorktreeFolderError extends Schema.TaggedError<TaskWorktreeFolderError>()(
  "WorkspaceFolderError",
  { path: Schema.String, reason: Schema.String },
) {}

/** Why a work tree could not be made: no project record, no forge access, a folder, or git. */
export type TaskWorktreeError =
  ProjectNotFound | ForgeAccessError | StateError | GitError | TaskWorktreeFolderError

/** The work tree of one attempt. */
export const TaskWorktree = Schema.Struct({
  /** `~/.agent-os/work/<project>/<task>/`: a git worktree of the user's clone. */
  path: Schema.String,
  /** `agent-os/<task>`. */
  branch: Schema.String,
  /** The forge's base branch of the project, such as `main`: the PR merges into it. */
  baseBranch: Schema.String,
  /** The URL of the project's repo on the forge. Git pushes to it and fetches from it. */
  cloneUrl: Schema.String,
  /**
   * The fork point from the forge's base branch: the base branch's commit for a new branch, or
   * the merge base when the attempt resumes a branch an earlier attempt pushed. After the turn
   * the runner finds the fork point again, because the agent may merge the base branch in.
   */
  base: Schema.String,
  /**
   * Git config for the agent process: a credential helper (`agent-os git-credential`) that asks
   * the daemon for forge access while this device holds the claim. Never a token.
   */
  env: Schema.Record(Schema.String, Schema.String),
})
export type TaskWorktree = typeof TaskWorktree.Type

/**
 * Work trees for task attempts (docs/execution.md, D2). No second clone: each task has
 * a git worktree of the project's repo, on branch `agent-os/<task>`: from the forge's base
 * branch, or from the forge's `agent-os/<task>` when an earlier attempt pushed it (a released
 * attempt resumes; a push never needs force).
 */
export class TaskWorktrees extends Context.Service<
  TaskWorktrees,
  {
    /** Fetches from the forge and adds the work tree (it replaces one left by a crash). */
    readonly prepareWorktree: (
      project: ProjectId,
      task: Task,
    ) => Effect.Effect<TaskWorktree, TaskWorktreeError>
    /** Removes the work tree. The branch stays: the next attempt and the PR use it. */
    readonly removeWorktree: (
      project: ProjectId,
      workspace: TaskWorktree,
    ) => Effect.Effect<void, TaskWorktreeError>
    /**
     * Removes the work trees and folders that remain of these tasks, such as those of a crash.
     * A task with no work tree left costs no git call. The branches stay.
     */
    readonly removeLeftoverWorktrees: (
      project: ProjectId,
      tasks: ReadonlyArray<TaskId>,
    ) => Effect.Effect<void, TaskWorktreeError>
    /**
     * Deletes this device's copies of the task branch `agent-os/<task>` in the user's clone.
     * For a `done` task: its code is on the base branch, and the forge deleted the branch.
     */
    readonly deleteTaskBranch: (
      project: ProjectId,
      task: TaskId,
    ) => Effect.Effect<void, TaskWorktreeError>
  }
>()("@agent-os/daemon/execution/TaskWorktrees") {}
