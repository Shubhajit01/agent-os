import type { DaemonEvent } from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"

/**
 * The events that `daemon.watch` streams to the GUI (docs/plans/local-gui.md, D6). In daemon
 * memory only: no replay, and a restart starts empty. `ProjectStateStore.applyChange` publishes a
 * `ProjectChangeApplied` after its transaction commits (a rolled-back change sends nothing), and
 * the `Scheduler` publishes a `SchedulerStatusChanged` when it pauses, resumes, or starts or ends
 * an attempt. `Planning` publishes a `PlanningProgressChanged` when a plan starts or ends.
 * `AppRuns` publishes an `AppRunChanged`. A `MergedCodeInFolder` follows each answer that the
 * user's folder has the merged code, also when nothing moved. Live Layer: `DaemonEventsPubSub`.
 */
export class DaemonEvents extends Context.Service<
  DaemonEvents,
  {
    /**
     * Sends the event to every subscriber now. It never waits for a slow subscriber: each one has
     * a bounded buffer that drops its oldest events when full, and the GUI reloads after a gap.
     */
    readonly publish: (event: DaemonEvent) => Effect.Effect<void>
    /** The events published from the moment the stream starts, until the caller stops it. */
    readonly subscribe: Stream.Stream<DaemonEvent>
  }
>()("@agent-os/daemon/state/DaemonEvents") {}
