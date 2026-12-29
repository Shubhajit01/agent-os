import {
  type DaemonEvent,
  FinalRequirementStatus,
  type PauseReason,
  type ProjectAnnouncement,
  type ProjectId,
  type RequirementId,
  type SchedulerStatus,
  type TaskId,
} from "@agent-os/domain"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import { DaemonEvents, ProjectStateStore } from "../../state/index.ts"
import { ProjectAnnouncements } from "../ProjectAnnouncements.ts"
import { ProjectChatStore } from "../ProjectChatStore.ts"

const isFinal = Schema.is(FinalRequirementStatus)

/** Two pauses with the same key are the same problem: the chat says it once. */
const keyOfPause = (reason: Extract<PauseReason, { _tag: "PausedByError" }>): string =>
  `${reason.errorCode} ${reason.task ?? ""}`

/** Needs `DaemonEvents`, `ProjectStateStore` and `ProjectChatStore`. */
export const ProjectAnnouncementsLive = Layer.effect(
  ProjectAnnouncements,
  Effect.gen(function* () {
    const events = yield* DaemonEvents
    const state = yield* ProjectStateStore
    const chat = yield* ProjectChatStore
    /** Two tasks can end at once, and both events then find the requirement done. */
    const announcedDoneRequirements = new Set<RequirementId>()
    const announcedPauses = new Map<ProjectId, string>()

    const announce = (project: ProjectId, announcement: ProjectAnnouncement) =>
      Effect.gen(function* () {
        yield* chat.append(project, { _tag: "Announcement", announcement })
        yield* events.publish({ _tag: "ProjectChatChanged", project })
      })

    /** The announcement for the requirement of `task`, when that task was the last one. */
    const announcementOfDoneRequirement = (project: ProjectId, task: TaskId) =>
      Effect.gen(function* () {
        const { requirementId } = yield* state.task(project, task)
        const requirements = yield* state.requirements(project)
        const requirement = requirements.find(({ id }) => id === requirementId)
        if (requirement?.status !== "done" || announcedDoneRequirements.has(requirementId)) {
          return Option.none<ProjectAnnouncement>()
        }
        announcedDoneRequirements.add(requirementId)
        const open = requirements.filter(({ status }) => !isFinal(status))
        if (open.every(({ status }) => status === "done")) {
          return Option.some<ProjectAnnouncement>({
            _tag: "EveryRequirementDone",
            doneRequirements: open.length,
          })
        }
        const tasks = yield* state.tasks(project)
        return Option.some<ProjectAnnouncement>({
          _tag: "RequirementDone",
          requirement: requirementId,
          mergedTasks: tasks.filter(
            (one) =>
              one.requirementId === requirementId && one.status === "done" && one.pr !== undefined,
          ).length,
        })
      })

    const announcePauseByError = (project: ProjectId, { reason }: SchedulerStatus) =>
      Effect.gen(function* () {
        if (reason === undefined) {
          announcedPauses.delete(project)
          return
        }
        if (reason._tag !== "PausedByError") return
        if (announcedPauses.get(project) === keyOfPause(reason)) return
        announcedPauses.set(project, keyOfPause(reason))
        yield* announce(project, { _tag: "WorkPaused", reason })
      })

    const announceEvent = (event: DaemonEvent) =>
      Effect.gen(function* () {
        if (event._tag === "SchedulerStatusChanged") {
          return yield* announcePauseByError(event.project, event.status)
        }
        if (event._tag !== "ProjectChangeApplied") return
        const { change } = event.entry
        if (change.type === "task.failed") {
          const { task, note } = change.payload
          return yield* announce(event.project, { _tag: "TaskFailed", task, reason: note })
        }
        if (change.type !== "task.done") return
        const done = yield* announcementOfDoneRequirement(event.project, change.payload.task)
        if (Option.isSome(done)) yield* announce(event.project, done.value)
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("The chat did not get the news", cause)),
      )

    return ProjectAnnouncements.of({
      announceWhileTheDaemonRuns: events.subscribe.pipe(
        Stream.runForEach(announceEvent),
        Effect.andThen(Effect.never),
      ),
    })
  }),
)
