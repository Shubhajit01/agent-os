import type {
  ModelSettingsOfRequirement,
  ProjectId,
  ProjectNotFound,
  Requirement,
  RequirementCannotBeReplaced,
  RequirementHasDependents,
  RequirementId,
  RequirementNotFound,
  RequirementText,
  TaskId,
} from "@agent-os/domain"
import { Context, type Effect, type Option } from "effect"
import type { ChangeError, StateError } from "../state/index.ts"
import type { ReplacementContext } from "./Planner.ts"

/** The unfinished tasks that a replacement or a cancel discarded. */
export interface DiscardedWork {
  readonly discarded: ReadonlyArray<TaskId>
}

/**
 * Change a requirement (docs/requirements.md, "Change a requirement"). A locked requirement never
 * changes: a new requirement replaces it. When the new one is locked, the old one's unfinished
 * tasks are discarded in the same transaction, and the old one becomes `replaced`. `done` and
 * `failed` tasks stay. Branches, commits and PRs stay; the PullRequestSync closes the open PRs.
 */
export class ChangeManager extends Context.Service<
  ChangeManager,
  {
    /**
     * `agent-os req change <old> "<change>"`. ProjectStateStore.requirement `old` (else
     * `RequirementNotFound`); its status must be replaceable (else `RequirementCannotBeReplaced`).
     * IdGenerator.make requirement, then apply requirement.created with `replaces: old` (and
     * the given fields of
     * `ownModelSettings`). Returns the new `draft`. The old work runs on until the
     * new one is locked.
     */
    readonly startChange: (
      project: ProjectId,
      old: RequirementId,
      change: RequirementText,
      ownModelSettings?: ModelSettingsOfRequirement,
    ) => Effect.Effect<
      Requirement,
      ProjectNotFound | RequirementNotFound | RequirementCannotBeReplaced | ChangeError
    >
    /**
     * Called by `RequirementRefinement.lock` inside its transaction, after requirement.locked of
     * `replacement`. Checks again that the old requirement is replaceable (it can be done by
     * now), applies task.discarded for each unfinished task of it, then requirement.replaced.
     * Tasks of other requirements that need its contracts keep waiting for the new plan (V8).
     */
    readonly discardWorkOfReplacedRequirement: (
      project: ProjectId,
      replacement: Requirement,
    ) => Effect.Effect<DiscardedWork, RequirementCannotBeReplaced | ChangeError>
    /**
     * `agent-os req cancel <id>`. In one transaction: the status must be replaceable (else
     * `RequirementCannotBeReplaced`); no unfinished task of another requirement may wait for one
     * of its unfinished tasks, or for a failed or discarded task of it or of an older form it
     * replaced (else `RequirementHasDependents`); task.discarded for each unfinished task, then
     * requirement.cancelled.
     */
    readonly cancel: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<
      DiscardedWork,
      RequirementNotFound | RequirementCannotBeReplaced | RequirementHasDependents | ChangeError
    >
    /**
     * For `Planning.planRequirement`: none when the requirement replaces nothing. Else the replaced
     * requirement, the `done` tasks of each older form, and the contracts of their failed or
     * discarded tasks that unfinished tasks of other requirements still need. Older forms are
     * followed to the first: a change of a change that was never planned still owes that work.
     */
    readonly replacementContext: (
      project: ProjectId,
      requirement: Requirement,
    ) => Effect.Effect<Option.Option<ReplacementContext>, StateError>
  }
>()("@agent-os/daemon/planning/ChangeManager") {}
