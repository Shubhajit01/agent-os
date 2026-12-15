import type { ProjectId } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"

export class OutboxError extends Schema.TaggedError<OutboxError>()("OutboxError", {
  reason: Schema.String,
}) {}

/** A forge call waiting to be sent. Recorded before the call (invariant 9). */
export type OutboxCommand = {
  readonly _tag: "OpenPullRequest"
  readonly task: string
  readonly branch: string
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
    /** Same idempotency key twice is a no-op. */
    readonly enqueue: (entry: Omit<OutboxEntry, "attempts">) => Effect.Effect<void, OutboxError>
    /** Sends what is pending, records results as events. Returns how many were sent. */
    readonly drain: (project: ProjectId) => Effect.Effect<number, OutboxError>
    readonly pending: (project: ProjectId) => Effect.Effect<ReadonlyArray<OutboxEntry>, OutboxError>
  }
>()("@agent-os/daemon/forge/Outbox") {}
