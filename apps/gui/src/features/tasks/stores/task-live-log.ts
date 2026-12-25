import type { ProjectId, TaskId } from "@agent-os/domain"
import type { RunLogLine } from "@agent-os/protocol"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"

/** Where the live log is: it follows the last attempt until that attempt ends. */
export type LiveLogState =
  | { readonly _tag: "Following" }
  | { readonly _tag: "AttemptEnded" }
  | { readonly _tag: "LogUnavailable"; readonly reason: string }

export interface TaskLiveLog {
  readonly lines: Accessor<ReadonlyArray<typeof RunLogLine.Type>>
  readonly liveLogState: Accessor<LiveLogState>
}

/** The run log of a task's last attempt, line by line as the agent works (`task.logs`). */
export function createTaskLiveLog(project: ProjectId, task: TaskId): TaskLiveLog {
  const daemon = useDaemonClient()
  const [lines, setLines] = createSignal<ReadonlyArray<typeof RunLogLine.Type>>([])
  const [liveLogState, setLiveLogState] = createSignal<LiveLogState>({ _tag: "Following" })

  const followTheLog = daemon["task.logs"]({ project, task }).pipe(
    Stream.runForEach((line) =>
      Effect.sync(() => {
        setLines((earlier) => [...earlier, line])
      }),
    ),
    Effect.matchCause({
      onSuccess: () => {
        setLiveLogState({ _tag: "AttemptEnded" })
      },
      onFailure: (cause) => {
        setLiveLogState({ _tag: "LogUnavailable", reason: String(cause) })
      },
    }),
  )

  onSettled(() => {
    const following = Effect.runFork(followTheLog)
    return () => {
      Effect.runFork(Fiber.interrupt(following))
    }
  })

  return { lines, liveLogState }
}
