import type { ClaimLost, ProjectId, PullRequestText, RepoPath, Task } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type {
  AgentAuthRequired,
  AgentNotFound,
  AgentProtocolError,
  AgentStartError,
  AgentUsageLimitReached,
} from "../agent/index.ts"
import type { ForgeAccessError } from "../forge/index.ts"
import type { GitError } from "../git/index.ts"
import type { ChangeError } from "../state/index.ts"
import type { TaskWorktreeError } from "./TaskWorktrees.ts"

/** Why an attempt did not run to its end. The `Scheduler` releases the task (D7). */
export type AttemptError =
  | TaskWorktreeError
  | ForgeAccessError
  | GitError
  | AgentNotFound
  | AgentStartError
  | AgentProtocolError
  | AgentAuthRequired
  | AgentUsageLimitReached
  | ClaimLost
  | ChangeError

/** How one attempt ended. The `Scheduler` applies the final change for it. */
export type AttemptOutcome =
  /** Criteria met, checks passed, branch pushed: `task.verified`. */
  | {
      readonly _tag: "Verified"
      readonly branch: string
      readonly head: string
      readonly pullRequest: PullRequestText
    }
  /** Criteria met with an empty diff: `task.done` (no change). */
  | { readonly _tag: "NoChange"; readonly reason: string }
  /** `outcome: failed`, a criterion not met, or a check failed: `task.failed`. */
  | { readonly _tag: "Failed"; readonly reason: string }
  /** The diff writes paths that conflict with a task in flight (D11): `task.failed`. */
  | { readonly _tag: "Conflict"; readonly paths: ReadonlyArray<RepoPath> }

/**
 * Runs one attempt of a claimed task (docs/execution.md, "One attempt"): work tree,
 * agent session with `workspace-write` access, heartbeat, run log. The agent commits and pushes
 * `agent-os/<task>` (D4); the runner then checks the result: clean tree, the forge branch is
 * `HEAD`, commit messages, and the diff against `spec.writes`. It applies `task.started` and
 * `task.footprint.grown`, never a final change. An error means the attempt did not run to its
 * end: the `Scheduler` releases the task (D7).
 */
export class TaskRunner extends Context.Service<
  TaskRunner,
  {
    readonly runAttempt: (
      project: ProjectId,
      /** A task claimed by this device. */
      task: Task,
    ) => Effect.Effect<AttemptOutcome, AttemptError>
  }
>()("@agent-os/daemon/execution/TaskRunner") {}
