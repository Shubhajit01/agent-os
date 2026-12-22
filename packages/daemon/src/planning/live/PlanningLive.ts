import {
  derive,
  FinalTaskStatus,
  type GraphEdge,
  type OpenNode,
  PlanInProgress,
  type ProjectId,
  type Requirement,
  type RequirementId,
  RequirementNotLocked,
  type TaskId,
} from "@agent-os/domain"
import { Effect, Layer, Option, Result } from "effect"
import { Agents } from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { ChangeManager } from "../ChangeManager.ts"
import { type OpenWork, Planner, type ReplacementContext } from "../Planner.ts"
import { Planning } from "../Planning.ts"

/**
 * `Planning` on the Core state (docs/planning.md): the default agent plans a locked
 * requirement through `Planner`; the plan is stored in one transaction. Changes are made by
 * this daemon for the local user. A replacement (slice 8) gets `ChangeManager.replacementContext`,
 * and the tasks that waited for its discarded work wait for the new providers. Needs `Projects`,
 * `Agents`, `Planner`, `ChangeManager`, `IdGenerator`, `ProjectStateStore` and `DeviceIdentity`.
 */
const FINAL: ReadonlySet<string> = new Set(FinalTaskStatus.literals)

export const PlanningLive = Layer.effect(
  Planning,
  Effect.gen(function* () {
    const projects = yield* Projects
    const agents = yield* Agents
    const planner = yield* Planner
    const changes = yield* ChangeManager
    const ids = yield* IdGenerator
    const state = yield* ProjectStateStore
    const device = yield* DeviceIdentity
    const actor = { kind: "daemon", id: device.deviceId } as const

    /**
     * Projects with a plan running in this daemon: one plan per project at a time, because a
     * plan reads the project's open work. One daemon per device (Lifecycle), so an in-memory
     * lock is enough; the checks again in the transaction are the safety net.
     */
    const running = new Set<ProjectId>()
    const exclusive = <A, E, R>(
      project: ProjectId,
      body: Effect.Effect<A, E, R>,
    ): Effect.Effect<A, E | PlanInProgress, R> =>
      Effect.acquireUseRelease(
        Effect.suspend(() => {
          if (running.has(project)) return Effect.fail(new PlanInProgress({ project }))
          running.add(project)
          return Effect.void
        }),
        () => body,
        () => Effect.sync(() => running.delete(project)),
      )

    /** The requirement, if it is `locked`. */
    const locked = (project: ProjectId, id: RequirementId) =>
      Effect.gen(function* () {
        const requirement = yield* state.requirement(project, id)
        if (requirement.status !== "locked") {
          return yield* new RequirementNotLocked({ requirement: id, status: requirement.status })
        }
        return requirement
      })

    /** Unfinished tasks of the other requirements of the project, as graph nodes. */
    const openTasks = (project: ProjectId, id: RequirementId) =>
      Effect.map(state.tasks(project), (tasks) =>
        tasks
          .filter((t) => t.requirementId !== id && !FINAL.has(t.status))
          .map((t): OpenNode => ({ key: t.id, spec: t.spec, dependsOn: t.dependsOn })),
      )

    const replacementContextOf = (project: ProjectId, requirement: Requirement) =>
      Effect.map(changes.replacementContext(project, requirement), Option.getOrUndefined)

    /**
     * The waiting task `edge.from` waits for the new provider `to` of `edge.contract`, and no
     * longer for the discarded tasks that provided it.
     */
    const moveWaitingTaskToNewProvider = (project: ProjectId, edge: GraphEdge, to: TaskId) =>
      Effect.gen(function* () {
        const tasks = yield* state.tasks(project)
        const waiting = tasks.find((t) => t.id === edge.from)
        const discardedProviders = tasks.filter(
          (t) =>
            t.status === "discarded" &&
            waiting?.dependsOn.includes(t.id) === true &&
            t.spec.provides.includes(edge.contract),
        )
        const from = edge.from as TaskId
        yield* state.apply(project, { type: "task.edge.added", payload: { from, to } }, actor)
        for (const provider of discardedProviders) {
          yield* state.apply(
            project,
            { type: "task.edge.removed", payload: { from, to: provider.id } },
            actor,
          )
        }
      })

    const withReplacement = (replacement: ReplacementContext | undefined) =>
      replacement === undefined ? {} : { replacement }

    const contractsToProvideAgainOf = (replacement: ReplacementContext | undefined) =>
      replacement === undefined
        ? {}
        : { contractsToProvideAgain: replacement.contractsToProvideAgain }

    return Planning.of({
      plan: (project, id) =>
        exclusive(
          project,
          Effect.gen(function* () {
            const { path } = yield* projects.get(project)
            const requirement = yield* locked(project, id)
            const openWork: OpenWork = {
              tasks: yield* openTasks(project, id),
              requirements: (yield* state.requirements(project)).filter(
                (r) => r.status === "locked" && r.id !== id,
              ),
            }
            const agent = yield* agents.default
            const draft = yield* planner.plan({
              launch: agent.launch,
              repo: path,
              requirement,
              openWork,
              ...withReplacement(yield* replacementContextOf(project, requirement)),
            })
            const nodes = draft.tasks.map(({ key, ...spec }) => ({ key, spec }))
            const taskIds = new Map<string, TaskId>()
            for (const node of nodes) {
              taskIds.set(node.key, (yield* ids.make("task")) as TaskId)
            }
            /** A key of the plan to its new task ID; an open task's key is its ID already. */
            const idOf = (key: string) => taskIds.get(key) ?? (key as TaskId)
            yield* state.transaction(
              Effect.gen(function* () {
                // Again inside the transaction, with the open work as it is now (V1).
                yield* locked(project, id)
                const graph = derive({
                  plan: nodes,
                  open: yield* openTasks(project, id),
                  ...contractsToProvideAgainOf(yield* replacementContextOf(project, requirement)),
                })
                if (Result.isFailure(graph)) return yield* graph.failure
                for (const node of nodes) {
                  yield* state.apply(
                    project,
                    {
                      type: "task.planned",
                      payload: {
                        task: idOf(node.key),
                        requirement: id,
                        version: requirement.version,
                        spec: node.spec,
                      },
                    },
                    actor,
                  )
                }
                for (const edge of graph.success.edges) {
                  yield* state.apply(
                    project,
                    {
                      type: "task.edge.added",
                      payload: { from: idOf(edge.from), to: idOf(edge.to) },
                    },
                    actor,
                  )
                }
                for (const edge of graph.success.edgesFromWaitingTasks) {
                  yield* moveWaitingTaskToNewProvider(project, edge, idOf(edge.to))
                }
              }),
            )
            const planned = new Set(taskIds.values())
            const byId = new Map(
              (yield* state.tasks(project)).filter((t) => planned.has(t.id)).map((t) => [t.id, t]),
            )
            return nodes.flatMap((n) => byId.get(idOf(n.key)) ?? [])
          }),
        ),

      tasks: (project) => state.tasks(project),
    })
  }),
)
