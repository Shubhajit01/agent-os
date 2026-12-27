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
  UnsuccessfulTaskStatus,
} from "@agent-os/domain"
import { Effect, Layer, Option } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { Projects } from "../../project/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { ChangeManager } from "../ChangeManager.ts"

const FINAL_TASK_STATUSES: ReadonlySet<string> = new Set(FinalTaskStatus.literals)
const REPLACEABLE_STATUSES: ReadonlySet<string> = new Set(ReplaceableRequirementStatus.literals)
const UNSUCCESSFUL_TASK_STATUSES: ReadonlySet<string> = new Set(UnsuccessfulTaskStatus.literals)

const isUnfinished = (task: Task) => !FINAL_TASK_STATUSES.has(task.status)
const isUnsuccessful = (task: Task) => UNSUCCESSFUL_TASK_STATUSES.has(task.status)

/** Each contract that `unsuccessful` tasks provided and `waiting` needs, with the waiting tasks. */
const contractsThatWaitingTasksNeed = (
  unsuccessful: ReadonlyArray<Task>,
  waiting: ReadonlyArray<Task>,
): ReadonlyArray<ContractToProvideAgain> => {
  const neededBy = new Map<string, Array<TaskId>>()
  for (const task of waiting) {
    const providers = unsuccessful.filter((d) => task.dependsOn.includes(d.id))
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
            state.applyChange(
              project,
              { type: "task.discarded", payload: { task: task.id } },
              actor,
            ),
            task.id,
          ),
        { discard: false },
      )

    /** Unfinished tasks outside `requirements` that wait for one of `providers`. */
    const tasksOfOtherRequirementsWaitingFor = (
      project: ProjectId,
      requirements: ReadonlySet<RequirementId>,
      providers: ReadonlyArray<Task>,
    ) =>
      Effect.map(state.tasks(project), (tasks) =>
        tasks.filter(
          (t) =>
            !requirements.has(t.requirementId) &&
            isUnfinished(t) &&
            t.dependsOn.some((d) => providers.some((p) => p.id === d)),
        ),
      )

    /**
     * The requirement and each older form it replaced, newest first. A change of a change that
     * was never planned still owes the work of the oldest form to the tasks that wait for it.
     */
    const requirementAndTheOnesItReplaced = (project: ProjectId, requirement: Requirement) =>
      Effect.gen(function* () {
        const versions = [requirement]
        let older = requirement.replaces
        while (older !== undefined) {
          const form = yield* requirementWeKnowExists(project, older)
          versions.push(form)
          older = form.replaces
        }
        return versions
      })

    /** The requirement this daemon just wrote, or checked a moment ago: it is there. */
    const requirementWeKnowExists = (project: ProjectId, id: RequirementId) =>
      state
        .requirement(project, id)
        .pipe(Effect.catchTag("RequirementNotFound", (e) => Effect.die(e)))

    return ChangeManager.of({
      startChange: (project, old, change, effortLimit) =>
        Effect.gen(function* () {
          yield* projects.get(project)
          yield* replaceableRequirement(project, old)
          const id = RequirementId.make(yield* ids.make("requirement"))
          yield* state.applyChange(
            project,
            {
              type: "requirement.created",
              payload: {
                requirement: id,
                text: change,
                replaces: old,
                ...(effortLimit === undefined ? {} : { effortLimit }),
              },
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
          yield* state.applyChange(
            project,
            { type: "requirement.replaced", payload: { requirement: old, by: replacement.id } },
            actor,
          )
          return { discarded }
        }),

      cancel: (project, id) =>
        state.transaction(
          Effect.gen(function* () {
            const requirement = yield* replaceableRequirement(project, id)
            const versions = yield* requirementAndTheOnesItReplaced(project, requirement)
            const versionIds = new Set(versions.map((r) => r.id))
            const unfinished = yield* unfinishedTasksOf(project, id)
            const unsuccessful = (yield* state.tasks(project)).filter(
              (t) => versionIds.has(t.requirementId) && isUnsuccessful(t),
            )
            const dependents = yield* tasksOfOtherRequirementsWaitingFor(project, versionIds, [
              ...unfinished,
              ...unsuccessful,
            ])
            if (dependents.length > 0) {
              return yield* new RequirementHasDependents({
                requirement: id,
                dependents: dependents.map((t) => t.id),
              })
            }
            const discarded = yield* discardEach(project, unfinished)
            yield* state.applyChange(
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
          const versions = yield* requirementAndTheOnesItReplaced(project, requirement)
          const versionIds = new Set(versions.map((r) => r.id))
          const tasksOfOlderForms = (yield* state.tasks(project)).filter(
            (t) => t.requirementId !== requirement.id && versionIds.has(t.requirementId),
          )
          const unsuccessful = tasksOfOlderForms.filter(isUnsuccessful)
          const waiting = yield* tasksOfOtherRequirementsWaitingFor(
            project,
            versionIds,
            unsuccessful,
          )
          return Option.some({
            replaced: yield* requirementWeKnowExists(project, requirement.replaces),
            builtTasks: tasksOfOlderForms.filter((t) => t.status === "done"),
            contractsToProvideAgain: contractsThatWaitingTasksNeed(unsuccessful, waiting),
          })
        }),
    })
  }),
)
