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
  readonly pauseProjects: (projects: ReadonlyArray<ProjectId>) => void
  readonly resumeProjects: (projects: ReadonlyArray<ProjectId>) => void
}

/** "Pause all" and "Resume all" on the Tasks page, "Pause" and "Resume" on a graph. The new status comes through `daemon.watch`. */
export function createSchedulerPausing(): SchedulerPausing {
  const daemon = useDaemonClient()
  const [pausingState, setPausingState] = createSignal<SchedulerPausingState>({ _tag: "Idle" })

  const askEachProject = (
    projects: ReadonlyArray<ProjectId>,
    rpc: "scheduler.pause" | "scheduler.resume",
    whileAsking: SchedulerPausingState,
  ) => {
    setPausingState(whileAsking)
    askDaemon(
      Effect.forEach(projects, (project) => daemon[rpc]({ project }), { discard: true }),
    ).then(
      () => setPausingState({ _tag: "Idle" }),
      (error: unknown) => setPausingState({ _tag: "Failed", reason: String(error) }),
    )
  }

  return {
    pausingState,
    pauseProjects: (projects) => askEachProject(projects, "scheduler.pause", { _tag: "Pausing" }),
    resumeProjects: (projects) =>
      askEachProject(projects, "scheduler.resume", { _tag: "Resuming" }),
  }
}
