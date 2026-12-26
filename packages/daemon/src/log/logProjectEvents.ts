import {
  type Change,
  type DaemonEvent,
  type ProjectId,
  type RequirementId,
  requirementDisplayName,
  type SchedulerStatus,
  type TaskId,
} from "@agent-os/domain"
import { Effect, Stream } from "effect"
import { ProjectRegistry } from "../project/index.ts"
import { DaemonEvents, ProjectStateStore } from "../state/index.ts"
import {
  type EventLogLine,
  logLineOfChange,
  logLineOfPlanningProgress,
  logLineOfSchedulerStatus,
  subjectOfChange,
} from "./logLineOfEvent.ts"

const LONGEST_REQUIREMENT_NAME = 60

const shortText = (text: string) => {
  const oneLine = text.replace(/\s+/g, " ").trim()
  return oneLine.length > LONGEST_REQUIREMENT_NAME
    ? `${oneLine.slice(0, LONGEST_REQUIREMENT_NAME)}…`
    : oneLine
}

const writeToLog = (projectName: string, line: EventLogLine) => {
  const values = [
    `${projectName}: ${line.message}`,
    ...(line.details === undefined ? [] : [line.details]),
  ]
  if (line.level === "Error") return Effect.logError(...values)
  return line.level === "Warning" ? Effect.logWarning(...values) : Effect.logInfo(...values)
}

/**
 * Writes one log line for each main event of every project, from `DaemonEvents`: what happened to its
 * requirements, tasks and pull requests, and when its work paused or went on. Never ends.
 */
export const logProjectEventsWhileTheDaemonRuns = Effect.gen(function* () {
  const events = yield* DaemonEvents
  const store = yield* ProjectStateStore
  const registry = yield* ProjectRegistry
  const lastSchedulerStatus = new Map<ProjectId, SchedulerStatus>()

  const nameOfProject = (project: ProjectId) =>
    registry.list.pipe(
      Effect.map((listed) => listed.find(({ record }) => record.id === project)?.record.name),
      Effect.orElseSucceed(() => undefined),
      Effect.map((name) => name ?? project),
    )

  const nameOfRequirement = (project: ProjectId, requirement: RequirementId) =>
    store.requirement(project, requirement).pipe(
      Effect.map(
        (row) => `Requirement "${shortText(requirementDisplayName(row))}" (${requirement})`,
      ),
      Effect.orElseSucceed(() => `Requirement ${requirement}`),
    )

  const nameOfTask = (project: ProjectId, task: TaskId) =>
    store.task(project, task).pipe(
      Effect.map(({ spec }) => `Task "${spec.title}" (${task})`),
      Effect.orElseSucceed(() => `Task ${task}`),
    )

  const lineOfChange = (project: ProjectId, change: Change) =>
    Effect.gen(function* () {
      const subject = subjectOfChange(change)
      const requirementName =
        subject.requirement === undefined
          ? undefined
          : yield* nameOfRequirement(project, subject.requirement)
      const taskName =
        subject.task === undefined ? undefined : yield* nameOfTask(project, subject.task)
      return logLineOfChange(change, {
        requirement: (id) => requirementName ?? `Requirement ${id}`,
        task: (id) => taskName ?? `Task ${id}`,
      })
    })

  const lineOfEvent = (event: DaemonEvent): Effect.Effect<EventLogLine | undefined> => {
    if (event._tag === "ProjectChangeApplied") {
      return lineOfChange(event.project, event.entry.change)
    }
    if (event._tag === "SchedulerStatusChanged") {
      const before = lastSchedulerStatus.get(event.project)
      lastSchedulerStatus.set(event.project, event.status)
      return Effect.succeed(logLineOfSchedulerStatus(before, event.status))
    }
    if (event._tag === "PlanningProgressChanged") {
      return Effect.map(nameOfRequirement(event.project, event.progress.requirement), (name) =>
        logLineOfPlanningProgress(event.progress, name),
      )
    }
    return Effect.undefined
  }

  yield* events.subscribe.pipe(
    Stream.runForEach((event) =>
      Effect.gen(function* () {
        const line = yield* lineOfEvent(event)
        if (line !== undefined) yield* writeToLog(yield* nameOfProject(event.project), line)
      }),
    ),
  )
})
