import { Effect, Fiber } from "effect"
import { type Accessor, createSignal, onSettled, untrack } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { type AgentActivity, agentActivitiesOf } from "../utils/agent-activity.ts"
import { followAttemptLog } from "../utils/follow-attempt-log.ts"
import { agentWorksOnTask, type TaskRow } from "../utils/task-groups.ts"

/** Where the live log is. */
export type LiveLogState =
  | { readonly _tag: "Following" }
  | { readonly _tag: "AttemptEnded" }
  | { readonly _tag: "LogUnavailable"; readonly reason: string }

export interface TaskLiveLog {
  /** What the agent did so far, newest first. */
  readonly activities: Accessor<ReadonlyArray<AgentActivity>>
  readonly liveLogState: Accessor<LiveLogState>
}

/**
 * What the agent does in the current attempt of a task, live from its run log (`task.logs`). It keeps
 * following while an agent has the task, also before the agent's first line. For another task or
 * attempt, make a new one.
 */
export function createTaskLiveLog(row: () => TaskRow): TaskLiveLog {
  const daemon = useDaemonClient()
  const [activities, setActivities] = createSignal<ReadonlyArray<AgentActivity>>([])
  const [liveLogState, setLiveLogState] = createSignal<LiveLogState>({ _tag: "Following" })

  const openLogOfAttempt = () => {
    const { project, task } = row()
    return daemon["task.logs"]({ project: project.id, task: task.id, attempt: task.attempts })
  }
  const followTheLog = followAttemptLog({
    openLog: () => untrack(openLogOfAttempt),
    attemptIsRunning: () => untrack(() => agentWorksOnTask(row().task)),
    showLines: (linesSoFar) => {
      setActivities(agentActivitiesOf(linesSoFar))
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

  return { activities, liveLogState }
}
