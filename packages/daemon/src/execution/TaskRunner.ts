import type { Lease, ProjectId, TaskId } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentProtocolError, AgentStartError } from "../agent/Errors.ts"
import type { OutboxError } from "../forge/Outbox.ts"
import type { GitError } from "../git/Git.ts"
import type { RecordError } from "../ledger/RecordError.ts"

export type AttemptOutcome =
  | { readonly _tag: "PullRequestQueued"; readonly branch: string }
  | { readonly _tag: "NoChange"; readonly reason: string }
  | { readonly _tag: "Failed"; readonly reason: string }

/**
 * Journey step 8. Runs one claimed attempt: worktree, agent session, live log,
 * then queues the PR in the outbox (one task, one PR: invariant 4).
 */
export class TaskRunner extends Context.Service<
  TaskRunner,
  {
    readonly run: (
      project: ProjectId,
      task: TaskId,
      lease: Lease,
    ) => Effect.Effect<
      AttemptOutcome,
      GitError | AgentStartError | AgentProtocolError | OutboxError | RecordError
    >
  }
>()("@agent-os/daemon/execution/TaskRunner") {}
