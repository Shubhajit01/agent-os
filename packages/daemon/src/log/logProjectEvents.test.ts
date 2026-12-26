import { expect, test } from "bun:test"
import type { DaemonEvent, ProjectId, SchedulerStatus, Task, TaskId } from "@agent-os/domain"
import { DateTime, Effect, Layer, Logger, Stream } from "effect"
import { ProjectRegistry } from "../project/index.ts"
import { DaemonEvents, ProjectStateStore } from "../state/index.ts"
import { logProjectEventsWhileTheDaemonRuns } from "./logProjectEvents.ts"

const PROJECT = "prj_01ARZ3NDEKTSV4RRFFQ69G5FAV" as ProjectId
const TASK = "tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV" as TaskId
const paused: SchedulerStatus = { paused: true, parallel: 2, inFlight: [] }

const events: ReadonlyArray<DaemonEvent> = [
  {
    _tag: "ProjectChangeApplied",
    project: PROJECT,
    entry: {
      subject: TASK,
      at: DateTime.makeUnsafe("2026-12-26T00:00:00Z"),
      actor: { kind: "daemon", id: "dmn_01ARZ3NDEKTSV4RRFFQ69G5FAV" as never },
      change: { type: "task.failed", payload: { task: TASK, note: "tests fail" } },
    },
  },
  { _tag: "SchedulerStatusChanged", project: PROJECT, status: paused },
  { _tag: "SchedulerStatusChanged", project: PROJECT, status: { ...paused, parallel: 3 } },
]

test("each main event is one line with the names of its project and task", async () => {
  const lines: Array<unknown> = []
  await Effect.runPromise(
    logProjectEventsWhileTheDaemonRuns.pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.mock(DaemonEvents, { subscribe: Stream.fromIterable(events) }),
          Layer.mock(ProjectStateStore, {
            task: () => Effect.succeed({ spec: { title: "Add login" } } as Task),
          }),
          Layer.mock(ProjectRegistry, {
            list: Effect.succeed([{ _tag: "Ok", record: { id: PROJECT, name: "shop" } } as never]),
          }),
          Logger.layer([
            Logger.make(({ logLevel, message }) => {
              lines.push([logLevel, message])
            }),
          ]),
        ),
      ),
    ),
  )
  expect(lines).toEqual([
    ["Error", [`shop: Task "Add login" (${TASK}) failed`, "tests fail"]],
    ["Info", ["shop: Work was paused by the user"]],
  ])
})
