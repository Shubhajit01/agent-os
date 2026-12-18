import type { ProjectId, Task } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"
import type { GitError } from "../git/index.ts"

/** The work tree of one attempt. */
export const Workspace = Schema.Struct({
  /** `~/.agent-os/work/<project>/<task>/`: a git worktree of the user's clone. */
  path: Schema.String,
  /** `agent-os/<task>`. */
  branch: Schema.String,
  /** The commit of `main` on the forge that the attempt starts from. The diff check uses it. */
  base: Schema.String,
  /**
   * Git config for the agent process: a credential helper (`agent-os git-credential`) that asks
   * the daemon for forge access while this device holds the claim. Never a token.
   */
  env: Schema.Record(Schema.String, Schema.String),
})
export type Workspace = typeof Workspace.Type

/**
 * Work trees for task attempts (docs/plans/task-execution.md, D2). No second clone: each task has
 * a git worktree of the project's repo, on branch `agent-os/<task>`, from the forge's `main`.
 */
export class Workspaces extends Context.Service<
  Workspaces,
  {
    /** Fetches `main` from the forge and adds the work tree (it replaces one left by a crash). */
    readonly prepare: (project: ProjectId, task: Task) => Effect.Effect<Workspace, GitError>
    /** Removes the work tree. The branch stays: the next attempt and the PR use it. */
    readonly remove: (project: ProjectId, workspace: Workspace) => Effect.Effect<void, GitError>
  }
>()("@agent-os/daemon/execution/Workspaces") {}
