import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import {
  loadProjectsWithMergedCodeToGet,
  type ProjectWithMergedCodeToGet,
} from "../api/projects-with-merged-code-to-get.ts"

/** Where the last press of "Get merged code" is. */
export type MergedCodeGettingState =
  | { readonly _tag: "NothingAsked" }
  | { readonly _tag: "Getting"; readonly project: ProjectId }
  | { readonly _tag: "InFolder"; readonly folder: string }
  | { readonly _tag: "Failed"; readonly project: ProjectId; readonly reason: string }

export interface MergedCode {
  /** Empty until the forge answers. */
  readonly projectsToGet: Accessor<ReadonlyArray<ProjectWithMergedCodeToGet>>
  readonly gettingState: Accessor<MergedCodeGettingState>
  /** `project.getMergedCode`: moves the user's folder forward to the merged code. */
  readonly getMergedCode: (project: typeof ProjectSummary.Type) => void
}

const isTaskDone = (event: DaemonEvent) =>
  event._tag === "ProjectChangeApplied" && event.entry.change.type === "task.done"

/**
 * The merged code that is not in the user's folders. It loads when the page opens, when a task is
 * done, after a press, and when the user comes back to the window (they may have run git).
 * A signal and not an async memo: the forge can be slow, and the page must not wait for it.
 */
export function createMergedCode(): MergedCode {
  const daemon = useDaemonClient()
  const [projectsToGet, setProjectsToGet] = createSignal<ReadonlyArray<ProjectWithMergedCodeToGet>>(
    [],
  )
  const [gettingState, setGettingState] = createSignal<MergedCodeGettingState>({
    _tag: "NothingAsked",
  })

  let lastLoad: Fiber.Fiber<void> | undefined
  const stopLastLoad = () => {
    if (lastLoad !== undefined) Effect.runFork(Fiber.interrupt(lastLoad))
  }
  const loadAgain = () => {
    stopLastLoad()
    lastLoad = Effect.runFork(
      loadProjectsWithMergedCodeToGet(daemon).pipe(
        Effect.flatMap((projects) =>
          Effect.sync(() => {
            setProjectsToGet(projects)
          }),
        ),
        Effect.ignore,
      ),
    )
  }

  onSettled(() => {
    loadAgain()
    window.addEventListener("focus", loadAgain)
    const watchingDoneTasks = Effect.runFork(
      daemon["daemon.watch"]().pipe(
        Stream.filter(isTaskDone),
        Stream.runForEach(() => Effect.sync(loadAgain)),
      ),
    )
    return () => {
      window.removeEventListener("focus", loadAgain)
      Effect.runFork(Fiber.interrupt(watchingDoneTasks))
      stopLastLoad()
    }
  })

  const getMergedCode = (project: typeof ProjectSummary.Type) => {
    setGettingState({ _tag: "Getting", project: project.id })
    void askDaemon(
      Effect.match(daemon["project.getMergedCode"]({ project: project.id }), {
        onSuccess: (status) => {
          setGettingState(
            status._tag === "InFolder"
              ? { _tag: "InFolder", folder: project.path }
              : { _tag: "NothingAsked" },
          )
          loadAgain()
        },
        onFailure: (error) =>
          setGettingState({
            _tag: "Failed",
            project: project.id,
            reason: daemonErrorMessage(error),
          }),
      }),
    )
  }
  return { projectsToGet, gettingState, getMergedCode }
}
