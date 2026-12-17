import type {
  InvalidPlan,
  ProjectId,
  ProjectNotFound,
  RequirementId,
  RequirementNotFound,
  RequirementNotLocked,
  Task,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type {
  AgentAuthRequired,
  AgentNotFound,
  AgentProtocolError,
  AgentStartError,
} from "../agent/index.ts"
import type { ChangeError, StateError } from "../state/index.ts"

/**
 * Plans a locked requirement into tasks (`agent-os req plan`, `agent-os tasks`). Use case
 * over `Projects`, `Agents`, `Planner`, `IdGenerator` and `ProjectStateStore`.
 * Flows: docs/slice6-planning.md.
 */
export class Planning extends Context.Service<
  Planning,
  {
    /**
     * 1. Projects.get (else `ProjectNotFound`); ProjectStateStore.requirement (else
     *    `RequirementNotFound`). Status not `locked`: `RequirementNotLocked` (a draft, or
     *    planned already: a change is a new requirement).
     * 2. Agents.default (none: `AgentNotFound`); Planner.plan in the project's repo.
     * 3. IdGenerator.make task for each key of the draft.
     * 4. One transaction: task.planned for each task (the requirement's version), then
     *    task.edge.added for each dependency. The requirement becomes `planned`.
     * On any failure nothing is stored. Returns the new tasks, in the order of the draft.
     */
    readonly plan: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<
      ReadonlyArray<Task>,
      | ProjectNotFound
      | RequirementNotFound
      | RequirementNotLocked
      | AgentNotFound
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | InvalidPlan
      | ChangeError
    >
    /** ProjectStateStore.tasks: every task of the project, oldest first. */
    readonly tasks: (project: ProjectId) => Effect.Effect<ReadonlyArray<Task>, StateError>
  }
>()("@agent-os/daemon/planning/Planning") {}
