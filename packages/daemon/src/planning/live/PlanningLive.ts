import { RequirementNotLocked, type TaskId } from "@agent-os/domain"
import { Effect, Layer } from "effect"
import { Agents } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { Planner } from "../Planner.ts"
import { Planning } from "../Planning.ts"

/**
 * `Planning` on the Core state (docs/slice6-planning.md): the default agent plans a locked
 * requirement through `Planner`; the plan is stored in one transaction. Changes are made by
 * this daemon for the local user. Needs `Projects`, `Agents`, `Planner`, `IdGenerator`,
 * `ProjectStateStore` and `DeviceIdentity`.
 */
export const PlanningLive = Layer.effect(
  Planning,
  Effect.gen(function* () {
    const projects = yield* Projects
    const agents = yield* Agents
    const planner = yield* Planner
    const ids = yield* IdGenerator
    const state = yield* ProjectStateStore
    const device = yield* DeviceIdentity
    const actor = { kind: "daemon", id: device.deviceId } as const

    return Planning.of({
      plan: (project, id) =>
        Effect.gen(function* () {
          const { path } = yield* projects.get(project)
          const requirement = yield* state.requirement(project, id)
          if (requirement.status !== "locked") {
            return yield* new RequirementNotLocked({ requirement: id, status: requirement.status })
          }
          const agent = yield* agents.default
          const draft = yield* planner.plan({ launch: agent.launch, repo: path, requirement })
          const taskIds = new Map<string, TaskId>()
          for (const task of draft.tasks) {
            taskIds.set(task.key, (yield* ids.make("task")) as TaskId)
          }
          const idOf = (key: string) => {
            const taskId = taskIds.get(key)
            // Planner checked that every dependency names a key of the draft.
            if (taskId === undefined) throw new Error(`unknown plan key ${key}`)
            return taskId
          }
          yield* state.transaction(
            Effect.gen(function* () {
              for (const task of draft.tasks) {
                yield* state.apply(
                  project,
                  {
                    type: "task.planned",
                    payload: {
                      task: idOf(task.key),
                      requirement: id,
                      version: requirement.version,
                      spec: {
                        title: task.title,
                        instructions: task.instructions,
                        acceptanceCriteria: task.acceptanceCriteria,
                      },
                    },
                  },
                  actor,
                )
              }
              for (const task of draft.tasks) {
                for (const dep of task.dependsOn) {
                  yield* state.apply(
                    project,
                    { type: "task.edge.added", payload: { from: idOf(task.key), to: idOf(dep) } },
                    actor,
                  )
                }
              }
            }),
          )
          const planned = new Set(taskIds.values())
          const byId = new Map(
            (yield* state.tasks(project)).filter((t) => planned.has(t.id)).map((t) => [t.id, t]),
          )
          return draft.tasks.flatMap((t) => byId.get(idOf(t.key)) ?? [])
        }),

      tasks: (project) => state.tasks(project),
    })
  }),
)
