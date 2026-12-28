import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import { Effect, Stream } from "effect"
import { DaemonEvents } from "../state/index.ts"
import { Projects } from "./Projects.ts"

const isTaskMerged = (event: DaemonEvent) =>
  event._tag === "ProjectChangeApplied" &&
  event.entry.change.type === "task.done" &&
  event.entry.change.payload.result.kind === "merged"

/**
 * Each time the PR of a task merges, gets the merged code into the user's folder. When it cannot,
 * the log says why, and the project's Tasks tab tries again and shows it. Never ends.
 */
export const getMergedCodeOfDoneTasksWhileTheDaemonRuns = Effect.gen(function* () {
  const events = yield* DaemonEvents
  const projects = yield* Projects

  const getMergedCodeAndLogIt = (project: ProjectId) =>
    projects.getMergedCode(project).pipe(
      Effect.flatMap((status) =>
        status._tag === "InFolder"
          ? Effect.logInfo(`The folder of project ${project} has the merged code`).pipe(
              Effect.andThen(events.publish({ _tag: "MergedCodeInFolder", project })),
            )
          : Effect.logWarning(`The folder of project ${project} misses merged code`, status),
      ),
      Effect.catchCause((cause) =>
        Effect.logWarning(`The merged code of project ${project} did not arrive`, cause),
      ),
    )

  yield* events.subscribe.pipe(
    Stream.filter(isTaskMerged),
    Stream.runForEach((event) => getMergedCodeAndLogIt(event.project)),
  )
})
