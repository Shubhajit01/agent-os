import { AgentUpdate, type ProjectId, type TaskId } from "@agent-os/domain"
import { Context, type Duration, type Effect, Schema, type Stream } from "effect"

/** One line of a run log file: an agent update of the attempt. */
export const RunLogEntry = Schema.Struct({
  at: Schema.DateTimeUtcFromString,
  update: AgentUpdate,
})
export type RunLogEntry = typeof RunLogEntry.Type

/**
 * Live logs per attempt: JSONL files `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl`
 * (docs/execution.md, D8). Local only. Never holds a secret.
 */
export class RunLog extends Context.Service<
  RunLog,
  {
    readonly write: (
      project: ProjectId,
      task: TaskId,
      attempt: number,
      update: AgentUpdate,
    ) => Effect.Effect<void>
    /** The attempt ended: `follow` streams of it end after their last line. */
    readonly finish: (project: ProjectId, task: TaskId, attempt: number) => Effect.Effect<void>
    /**
     * Past lines, then live lines until the attempt ends (`agent-os logs`). An attempt with no
     * file gives an empty stream.
     */
    readonly follow: (
      project: ProjectId,
      task: TaskId,
      attempt: number,
    ) => Stream.Stream<RunLogEntry>
    /** The lines that an attempt's log holds now. It does not wait for more. */
    readonly linesSoFar: (
      project: ProjectId,
      task: TaskId,
      attempt: number,
    ) => Effect.Effect<ReadonlyArray<RunLogEntry>>
    /** The attempts of a task that have a log, in order. */
    readonly attempts: (project: ProjectId, task: TaskId) => Effect.Effect<ReadonlyArray<number>>
    /** Deletes logs older than `maxAge` (14 days by default). Returns how many files went. */
    readonly prune: (maxAge: Duration.Input) => Effect.Effect<number>
  }
>()("@agent-os/daemon/agent/RunLog") {}
