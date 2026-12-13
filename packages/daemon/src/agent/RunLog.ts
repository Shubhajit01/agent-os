import type { AttemptId } from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type { AgentUpdate } from "./AgentRuntime.ts"

export interface RunLogEntry {
  readonly at: Date
  readonly update: AgentUpdate
}

/** Live logs and ACP traces per attempt (`~/.agent-os/<project>/runs/`). Local only (ADR-8). */
export class RunLog extends Context.Service<
  RunLog,
  {
    readonly write: (attempt: AttemptId, update: AgentUpdate) => Effect.Effect<void>
    /** Past lines, then live lines until the attempt ends (`agent-os logs`). */
    readonly follow: (attempt: AttemptId) => Stream.Stream<RunLogEntry>
  }
>()("@agent-os/daemon/agent/RunLog") {}
