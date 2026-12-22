import {
  type ContractToProvideAgain,
  FinalTaskStatus,
  type ProjectId,
  ReplaceableRequirementStatus,
  type Requirement,
  RequirementCannotBeReplaced,
  RequirementHasDependents,
  RequirementId,
  type Task,
  type TaskId,
} from "@agent-os/domain"
import { Effect, Layer, Option } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { ChangeManager } from "../ChangeManager.ts"

const FINAL_TASK_STATUSES: ReadonlySet<string> = new Set(FinalTaskStatus.literals)
const REPLACEABLE_STATUSES: ReadonlySet<string> = new Set(ReplaceableRequirementStatus.literals)

const isUnfinished = (task: Task) => !FINAL_TASK_STATUSES.has(task.status)

/** Each contract that `discarded` provided and `waiting` needs, with the waiting tasks. */
const contractsThatWaitingTasksNeed = (
  discarded: ReadonlyArray<Task>,
  waiting: ReadonlyArray<Task>,
): ReadonlyArray<ContractToProvideAgain> => {
  const neededBy = new Map<string, Array<TaskId>>()
  for (const task of waiting) {
    const providers = discarded.filter((d) => task.dependsOn.includes(d.id))
    for (const contract of task.spec.needs) {
      if (providers.some((p) => p.spec.provides.includes(contract))) {
        neededBy.set(contract, [...(neededBy.get(contract) ?? []), task.id])
      }
    }
  }
  return [...neededBy.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([contract, tasks]) => ({
      contract: contract as ContractToProvideAgain["contract"],
      neededBy: tasks,
    }))
}

/**
 * `ChangeManager` on the Core state (docs/requirements.md, "Change a requirement"). Changes are made by this
 * daemon for the local user. Needs `Projects`, `IdGenerator`, `ProjectStateStore` and
 * `DeviceIdentity`.
 */
export const ChangeManagerLive = Layer.effect(
  ChangeManager,
  Effect.gen(function* () {
    const projects = yield* Projects
    const ids = yield* IdGenerator
    const state = yield* ProjectStateStore
    const device = yield* DeviceIdentity
    const actor = { kind: "daemon", id: device.deviceId } as const

    /** The requirement, if its status lets it be replaced or cancelled (C6). */
    const replaceableRequirement = (project: ProjectId, id: RequirementId) =>
      Effect.gen(function* () {
        const requirement = yield* state.requirement(project, id)
        if (!REPLACEABLE_STATUSES.has(requirement.status)) {
          return yield* new RequirementCannotBeReplaced({
            requirement: id,
            status: requirement.status,
          })
        }
        return requirement
      })

    const unfinishedTasksOf = (project: ProjectId, id: RequirementId) =>
      Effect.map(state.tasks(project), (tasks) =>
        tasks.filter((t) => t.requirementId === id && isUnfinished(t)),
      )

    const discardEach = (project: ProjectId, tasks: ReadonlyArray<Task>) =>
      Effect.forEach(
        tasks,
        (task) =>
          Effect.as(
            state.apply(project, { type: "task.discarded", payload: { task: task.id } }, actor),
            task.id,
          ),
        { discard: false },
      )

    /** Unfinished tasks of other requirements that wait for one of `providers`. */
    const tasksOfOtherRequirementsWaitingFor = (
      project: ProjectId,
      id: RequirementId,
      providers: ReadonlyArray<Task>,
    ) =>
      Effect.map(state.tasks(project), (tasks) =>
        tasks.filter(
          (t) =>
            t.requirementId !== id &&
            isUnfinished(t) &&
            t.dependsOn.some((d) => providers.some((p) => p.id === d)),
        ),
      )

    /** The requirement this daemon just wrote, or checked a moment ago: it is there. */
    const requirementWeKnowExists = (project: ProjectId, id: RequirementId) =>
      state
        .requirement(project, id)
        .pipe(Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)))

    return ChangeManager.of({
      startChange: (project, old, change) =>
        Effect.gen(function* () {
          yield* projects.get(project)
          yield* replaceableRequirement(project, old)
          const id = RequirementId.make(yield* ids.make("requirement"))
          yield* state.apply(
            project,
            {
              type: "requirement.created",
              payload: { requirement: id, text: change, replaces: old },
            },
            actor,
          )
          return yield* requirementWeKnowExists(project, id)
        }),

      discardWorkOfReplacedRequirement: (project, replacement) =>
        Effect.gen(function* () {
          const old = replacement.replaces
          if (old === undefined) return { discarded: [] }
          yield* replaceableRequirement(project, old).pipe(
            Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)),
          )
          const discarded = yield* discardEach(project, yield* unfinishedTasksOf(project, old))
          yield* state.apply(
            project,
            { type: "requirement.replaced", payload: { requirement: old, by: replacement.id } },
            actor,
          )
          return { discarded }
        }),

      cancel: (project, id) =>
        state.transaction(
          Effect.gen(function* () {
            yield* replaceableRequirement(project, id)
            const unfinished = yield* unfinishedTasksOf(project, id)
            const dependents = yield* tasksOfOtherRequirementsWaitingFor(project, id, unfinished)
            if (dependents.length > 0) {
              return yield* new RequirementHasDependents({
                requirement: id,
                dependents: dependents.map((t) => t.id),
              })
            }
            const discarded = yield* discardEach(project, unfinished)
            yield* state.apply(
              project,
              { type: "requirement.cancelled", payload: { requirement: id } },
              actor,
            )
            return { discarded }
          }),
        ),

      replacementContext: (project, requirement: Requirement) =>
        Effect.gen(function* () {
          if (requirement.replaces === undefined) return Option.none()
          const replaced = yield* requirementWeKnowExists(project, requirement.replaces)
          const tasks = yield* state.tasks(project)
          const tasksOfReplaced = tasks.filter((t) => t.requirementId === replaced.id)
          const discarded = tasksOfReplaced.filter((t) => t.status === "discarded")
          const waiting = yield* tasksOfOtherRequirementsWaitingFor(project, replaced.id, discarded)
          return Option.some({
            replaced,
            builtTasks: tasksOfReplaced.filter((t) => t.status === "done"),
            contractsToProvideAgain: contractsThatWaitingTasksNeed(discarded, waiting),
          })
        }),
    })
  }),
)
