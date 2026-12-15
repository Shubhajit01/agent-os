import type { AttemptId, ProjectId, TaskId } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"

export class OutboxError extends Schema.TaggedError<OutboxError>()("OutboxError", {
  reason: Schema.String,
}) {}

/** A forge call waiting to be sent. Recorded before the call (invariant 9). */
export type OutboxCommand = {
  readonly _tag: "OpenPullRequest"
  readonly task: TaskId
  readonly attemptId: AttemptId
  readonly branch: string
  readonly base: string
  readonly title: string
  readonly body: string
}

export interface OutboxEntry {
  readonly project: ProjectId
  readonly idempotencyKey: string
  readonly command: OutboxCommand
  readonly attempts: number
}

/**
 * Durable queue of forge side effects (a table in the project's SQLite file). The forge holds
 * only code and PRs, so the only call is opening a PR (docs/core-state.md). When the forge is down,
 * the Core goes on locally and the outbox sends the calls later.
 */
export class Outbox extends Context.Service<
  Outbox,
  {
    /** Joins the open `EventLog.transaction`. Same idempotency key twice is a no-op. */
    readonly enqueue: (entry: Omit<OutboxEntry, "attempts">) => Effect.Effect<void, OutboxError>
    /**
     * Sends what is pending. For a PR: find it by branch first, open it only if there is none,
     * then `EventLog.record(pr.linked)` and drop the row, in one transaction. A crash at any
     * step repeats it with no second PR (invariant 9). Returns how many were sent.
     */
    readonly drain: (project: ProjectId) => Effect.Effect<number, OutboxError>
    readonly pending: (project: ProjectId) => Effect.Effect<ReadonlyArray<OutboxEntry>, OutboxError>
  }
>()("@agent-os/daemon/forge/Outbox") {}
