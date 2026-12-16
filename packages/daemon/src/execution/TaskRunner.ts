import type { ProjectId, Task } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentAuthRequired, AgentProtocolError, AgentStartError } from "../agent/index.ts"
import type { GitError } from "../git/index.ts"
import type { ChangeError } from "../state/index.ts"

export type AttemptOutcome =
  | { readonly _tag: "Verified"; readonly branch: string }
  | { readonly _tag: "NoChange"; readonly reason: string }
  | { readonly _tag: "Failed"; readonly reason: string }

/**
 * Journey step 8. Runs one attempt of a claimed task on its branch `agent-os/<task>`: worktree,
 * agent session, live log,
 * then applies `task.verified`; the `Reconciler` opens the PR (one task, one PR: invariant 4).
 */
export class TaskRunner extends Context.Service<
  TaskRunner,
  {
    readonly run: (
      project: ProjectId,
      /** A task claimed by this device. */
      task: Task,
    ) => Effect.Effect<
      AttemptOutcome,
      GitError | AgentStartError | AgentProtocolError | AgentAuthRequired | ChangeError
    >
  }
>()("@agent-os/daemon/execution/TaskRunner") {}
