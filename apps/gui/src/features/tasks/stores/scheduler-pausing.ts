import type { ProjectId } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/** Where "Pause all" or "Resume all" is. */
export type SchedulerPausingState =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Pausing" }
  | { readonly _tag: "Resuming" }
  | { readonly _tag: "Failed"; readonly reason: string }

export interface SchedulerPausing {
  readonly pausingState: Accessor<SchedulerPausingState>
  /** `scheduler.pause` for each project: a safety stop. Attempts in flight stop. */
  readonly pauseAll: (projects: ReadonlyArray<ProjectId>) => void
  readonly resumeAll: (projects: ReadonlyArray<ProjectId>) => void
  /**
   * Counts the pauses and resumes that ended. A pause is not a project change, so
   * `daemon.watch` does not report it: the page loads again when this count grows.
   */
  readonly endedRequestCount: Accessor<number>
}

/** "Pause all" and "Resume all" on the Tasks page. */
export function createSchedulerPausing(): SchedulerPausing {
  const daemon = useDaemonClient()
  const [pausingState, setPausingState] = createSignal<SchedulerPausingState>({ _tag: "Idle" })
  const [endedRequestCount, setEndedRequestCount] = createSignal(0)

  const askEachProject = (
    projects: ReadonlyArray<ProjectId>,
    rpc: "scheduler.pause" | "scheduler.resume",
    whileAsking: SchedulerPausingState,
  ) => {
    setPausingState(whileAsking)
    askDaemon(Effect.forEach(projects, (project) => daemon[rpc]({ project }), { discard: true }))
      .then(
        () => setPausingState({ _tag: "Idle" }),
        (error: unknown) => setPausingState({ _tag: "Failed", reason: String(error) }),
      )
      .finally(() => setEndedRequestCount((count) => count + 1))
  }

  return {
    pausingState,
    pauseAll: (projects) => askEachProject(projects, "scheduler.pause", { _tag: "Pausing" }),
    resumeAll: (projects) => askEachProject(projects, "scheduler.resume", { _tag: "Resuming" }),
    endedRequestCount,
  }
}
