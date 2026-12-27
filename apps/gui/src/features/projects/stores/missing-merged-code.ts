import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import {
  getMergedCodeAndFindWhatIsMissing,
  type MissingMergedCode,
} from "../api/missing-merged-code.ts"

/**
 * The merged code that is not in the project's folder: `undefined` when it is all there, and until
 * the forge answers. It gets the code when the page opens, when a task is done, and when the user
 * comes back to the window (they may have run git, so what was in the way may be gone).
 * A signal and not an async memo: the forge can be slow, and the page must not wait for it.
 */
export function createMissingMergedCode(
  project: ProjectId,
): Accessor<MissingMergedCode | undefined> {
  const daemon = useDaemonClient()
  const [missingMergedCode, setMissingMergedCode] = createSignal<MissingMergedCode>()

  const isTaskOfProjectDone = (event: DaemonEvent) =>
    event._tag === "ProjectChangeApplied" &&
    event.project === project &&
    event.entry.change.type === "task.done"

  let lastTry: Fiber.Fiber<void> | undefined
  const stopLastTry = () => {
    if (lastTry !== undefined) Effect.runFork(Fiber.interrupt(lastTry))
  }
  const getMergedCode = () => {
    stopLastTry()
    lastTry = Effect.runFork(
      getMergedCodeAndFindWhatIsMissing(daemon, project).pipe(
        Effect.orElseSucceed(() => undefined),
        Effect.flatMap((missing) =>
          Effect.sync(() => {
            setMissingMergedCode(missing)
          }),
        ),
      ),
    )
  }

  onSettled(() => {
    getMergedCode()
    window.addEventListener("focus", getMergedCode)
    const watchingDoneTasks = Effect.runFork(
      daemon["daemon.watch"]().pipe(
        Stream.filter(isTaskOfProjectDone),
        Stream.runForEach(() => Effect.sync(getMergedCode)),
      ),
    )
    return () => {
      window.removeEventListener("focus", getMergedCode)
      Effect.runFork(Fiber.interrupt(watchingDoneTasks))
      stopLastTry()
    }
  })

  return missingMergedCode
}
