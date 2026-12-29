import { describe, expect, test } from "bun:test"
import {
  type DaemonEvent,
  DeviceId,
  type ProjectChatContent,
  ProjectChatMessageId,
  ProjectId,
  type Requirement,
  RequirementId,
  type SchedulerStatus,
  type Task,
  TaskId,
} from "@agent-os/domain"
import { DateTime, Effect, Fiber, Layer } from "effect"
import { DaemonEvents, DaemonEventsPubSub, ProjectStateStore } from "../../state/index.ts"
import { ProjectAnnouncements } from "../ProjectAnnouncements.ts"
import { ProjectChatStore } from "../ProjectChatStore.ts"
import { ProjectAnnouncementsLive } from "./ProjectAnnouncementsLive.ts"

const project = ProjectId.make("prj_01JZ0000000000000000000000")
const task = TaskId.make("tsk_01JZ0000000000000000000000")
const first = RequirementId.make("req_01JZ0000000000000000000001")
const second = RequirementId.make("req_01JZ0000000000000000000002")

const requirement = (id: RequirementId, status: Requirement["status"]) =>
  ({ id, status }) as Requirement
const mergedTask = { id: task, requirementId: first, status: "done", pr: {} } as Task

const taskChange = (
  change:
    | { type: "task.done"; payload: { task: TaskId; result: { kind: "merged"; commit: string } } }
    | { type: "task.failed"; payload: { task: TaskId; note: string } },
): DaemonEvent => ({
  _tag: "ProjectChangeApplied",
  project,
  entry: {
    subject: task,
    at: DateTime.nowUnsafe(),
    actor: { kind: "daemon", id: DeviceId.make("dmn_01JZ0000000000000000000000") },
    change,
  },
})
const taskDone = taskChange({
  type: "task.done",
  payload: { task, result: { kind: "merged", commit: "abc" } },
})

const paused = (errorCode: string | undefined): DaemonEvent => ({
  _tag: "SchedulerStatusChanged",
  project,
  status: (errorCode === undefined
    ? { reason: { _tag: "PausedByUser" } }
    : { reason: { _tag: "PausedByError", errorCode, message: "no" } }) as SchedulerStatus,
})

/** Publishes the events and gives the messages that the chat got. */
const announcedFor = (
  published: ReadonlyArray<DaemonEvent>,
  requirements: ReadonlyArray<Requirement> = [],
  requirementOfNextTask: () => RequirementId = () => first,
) => {
  const announced: Array<ProjectChatContent> = []
  const layer = ProjectAnnouncementsLive.pipe(
    Layer.provideMerge(DaemonEventsPubSub),
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(ProjectStateStore)({
          task: () =>
            Effect.sync(() => ({ ...mergedTask, requirementId: requirementOfNextTask() })),
          tasks: () => Effect.succeed([mergedTask]),
          requirements: () => Effect.succeed(requirements),
        }),
        Layer.mock(ProjectChatStore)({
          append: (_project, content) =>
            Effect.sync(() => {
              announced.push(content)
              return {
                id: ProjectChatMessageId.make("msg_01JZ0000000000000000000000"),
                content,
                at: DateTime.nowUnsafe(),
              }
            }),
        }),
      ),
    ),
  )
  return Effect.runPromise(
    Effect.gen(function* () {
      const announcements = yield* ProjectAnnouncements
      const events = yield* DaemonEvents
      const fiber = yield* Effect.forkChild(announcements.announceWhileTheDaemonRuns)
      yield* Effect.sleep("50 millis")
      yield* Effect.forEach(published, events.publish, { discard: true })
      yield* Effect.sleep("50 millis")
      yield* Fiber.interrupt(fiber)
      return announced.flatMap((content) =>
        content._tag === "Announcement" ? [content.announcement] : [],
      )
    }).pipe(Effect.provide(layer)),
  )
}

describe("ProjectAnnouncementsLive", () => {
  test("a done requirement is told once, with its merged tasks", async () => {
    const announced = await announcedFor(
      [taskDone, taskDone],
      [requirement(first, "done"), requirement(second, "planned")],
    )
    expect(announced).toEqual([{ _tag: "RequirementDone", requirement: first, mergedTasks: 1 }])
  })

  test("the last open requirement says that every requirement is done", async () => {
    const announced = await announcedFor(
      [taskDone],
      [requirement(first, "done"), requirement(second, "cancelled")],
    )
    expect(announced).toEqual([{ _tag: "EveryRequirementDone", doneRequirements: 1 }])
  })

  test("two requirements that are done at once are told once", async () => {
    let asked = 0
    const announced = await announcedFor(
      [taskDone, taskDone],
      [requirement(first, "done"), requirement(second, "done")],
      () => (asked++ === 0 ? first : second),
    )
    expect(announced).toEqual([{ _tag: "EveryRequirementDone", doneRequirements: 2 }])
  })

  test("a draft that waits keeps the chat from saying that every requirement is done", async () => {
    const announced = await announcedFor(
      [taskDone],
      [requirement(first, "done"), requirement(second, "draft")],
    )
    expect(announced.map(({ _tag }) => _tag)).toEqual(["RequirementDone"])
  })

  test("a failed task is told with its reason", async () => {
    const announced = await announcedFor([
      taskChange({ type: "task.failed", payload: { task, note: "tests fail" } }),
    ])
    expect(announced).toEqual([{ _tag: "TaskFailed", task, reason: "tests fail" }])
  })

  test("a pause by an error is told once until work goes on; a pause by the user is not", async () => {
    const announced = await announcedFor([
      paused(undefined),
      paused("AgentAuthRequired"),
      paused("AgentAuthRequired"),
      { _tag: "SchedulerStatusChanged", project, status: {} as SchedulerStatus },
      paused("AgentAuthRequired"),
    ])
    expect(announced.map(({ _tag }) => _tag)).toEqual(["WorkPaused", "WorkPaused"])
  })
})
