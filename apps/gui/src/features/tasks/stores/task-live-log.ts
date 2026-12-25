import type { ProjectId, TaskId } from "@agent-os/domain"
import type { RunLogLine } from "@agent-os/protocol"
import { Effect, Fiber } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { followAttemptLog } from "../utils/follow-attempt-log.ts"

/** Where the live log is. */
export type LiveLogState =
  | { readonly _tag: "Following" }
  | { readonly _tag: "AttemptEnded" }
  | { readonly _tag: "LogUnavailable"; readonly reason: string }

export interface TaskLiveLog {
  readonly lines: Accessor<ReadonlyArray<typeof RunLogLine.Type>>
  readonly liveLogState: Accessor<LiveLogState>
}

/**
 * The run log of one attempt of a task, line by line as the agent works (`task.logs`). It keeps
 * following while `attemptIsRunning()` holds, also before the agent's first line.
 */
export function createTaskLiveLog(
  project: ProjectId,
  task: TaskId,
  attempt: number,
  attemptIsRunning: () => boolean,
): TaskLiveLog {
  const daemon = useDaemonClient()
  const [lines, setLines] = createSignal<ReadonlyArray<typeof RunLogLine.Type>>([])
  const [liveLogState, setLiveLogState] = createSignal<LiveLogState>({ _tag: "Following" })

  const followTheLog = followAttemptLog({
    openLog: () => daemon["task.logs"]({ project, task, attempt }),
    attemptIsRunning,
    showLines: (linesSoFar) => {
      setLines(linesSoFar)
    },
    retryAfter: "1 second",
  }).pipe(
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
