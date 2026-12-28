import type { AppRunCommandState, DaemonEvent, ProjectId } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { isOnlyForTheRunButton } from "./daemon-changes.ts"
import { useDaemonClient } from "./daemon-client.ts"

/** An event about the Run button of this project. */
export const isAboutTheRunButtonOf = (project: ProjectId) => (event: DaemonEvent) =>
  isOnlyForTheRunButton(event) && event.project === project

/**
 * The command that starts the project's app: `undefined` until the daemon answers. It loads again
 * when the command or the user's folder changed, and when the user comes back to the window (they
 * may have changed the project's files).
 */
export function createAppRunCommand(project: ProjectId): Accessor<AppRunCommandState | undefined> {
  const daemon = useDaemonClient()
  const [commandState, setCommandState] = createSignal<AppRunCommandState>()

  let lastAsk: Fiber.Fiber<void> | undefined
  const stopLastAsk = () => {
    if (lastAsk !== undefined) Effect.runFork(Fiber.interrupt(lastAsk))
  }
  const askAgain = () => {
    stopLastAsk()
    lastAsk = Effect.runFork(
      daemon["project.appRunCommand"]({ project }).pipe(
        Effect.flatMap((state) =>
          Effect.sync(() => {
            setCommandState(() => state)
          }),
        ),
        Effect.ignore,
      ),
    )
  }

  onSettled(() => {
    askAgain()
    window.addEventListener("focus", askAgain)
    const watching = Effect.runFork(
      daemon["daemon.watch"]().pipe(
        Stream.filter(isAboutTheRunButtonOf(project)),
        Stream.runForEach(() => Effect.sync(askAgain)),
      ),
    )
    return () => {
      window.removeEventListener("focus", askAgain)
      Effect.runFork(Fiber.interrupt(watching))
      stopLastAsk()
    }
  })

  return commandState
}
