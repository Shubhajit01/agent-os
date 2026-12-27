import { expect, test } from "bun:test"
import type { Change, DaemonEvent, ProjectId, TaskId } from "@agent-os/domain"
import { DateTime, Effect, Layer, Logger, Stream } from "effect"
import { GitError } from "../git/index.ts"
import { DaemonEvents } from "../state/index.ts"
import { getMergedCodeOfDoneTasksWhileTheDaemonRuns } from "./getMergedCodeOfDoneTasks.ts"
import { Projects } from "./Projects.ts"

const PROJECT_WITH_ERROR = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const PROJECT = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAW" as ProjectId
const PROJECT_WITH_NO_CHANGE = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAX" as ProjectId
const TASK = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV" as TaskId

type TaskResult = Extract<Change, { readonly type: "task.done" }>["payload"]["result"]

const taskDone = (project: ProjectId, result: TaskResult): DaemonEvent => ({
  _tag: "ProjectChangeApplied",
  project,
  entry: {
    subject: TASK,
    at: DateTime.makeUnsafe("2026-12-27T00:00:00Z"),
    actor: { kind: "daemon", id: "dmn_01ARZ3NDEKTSV4RRFFQ69G5FAV" as never },
    change: { type: "task.done", payload: { task: TASK, result } },
  },
})

test("each merged task gets the code of its project, also after one that fails", async () => {
  const projectsAsked: Array<ProjectId> = []
  const events = [
    taskDone(PROJECT_WITH_ERROR, { kind: "merged", commit: "abc" }),
    taskDone(PROJECT_WITH_NO_CHANGE, { kind: "no-change", note: "it is there already" }),
    taskDone(PROJECT, { kind: "merged", commit: "def" }),
  ]
  await Effect.runPromise(
    getMergedCodeOfDoneTasksWhileTheDaemonRuns.pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.mock(DaemonEvents, { subscribe: Stream.fromIterable(events) }),
          Layer.mock(Projects, {
            getMergedCode: (project) => {
              projectsAsked.push(project)
              return project === PROJECT_WITH_ERROR
                ? Effect.fail(new GitError({ command: "git fetch", exitCode: 1, stderr: "down" }))
                : Effect.succeed({ _tag: "InFolder" })
            },
          }),
          Logger.layer([]),
        ),
      ),
    ),
  )
  expect(projectsAsked).toEqual([PROJECT_WITH_ERROR, PROJECT])
})
