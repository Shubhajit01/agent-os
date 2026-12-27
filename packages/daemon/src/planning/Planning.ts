import type {
  InvalidPlan,
  PlanInProgress,
  PlanNotWaitingForApproval,
  PlanningProgress,
  ProjectId,
  ProjectNotFound,
  Requirement,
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
  AgentUsageLimitReached,
} from "../agent/index.ts"
import type { ChangeError, StateError } from "../state/index.ts"

/**
 * Plans a locked requirement into tasks (`agent-os req plan`, `agent-os tasks`). Use case
 * over `Projects`, `Agents`, `Planner`, `IdGenerator` and `ProjectStateStore`.
 * Flows: docs/planning.md.
 */
export class Planning extends Context.Service<
  Planning,
  {
    /**
     * One plan per project at a time (owner, 2026-12-18): a second call while one runs fails
     * at once with `PlanInProgress`. An in-memory lock in this daemon, released on success,
     * error and interruption; a crash ends it with the process.
     * 1. Projects.get (else `ProjectNotFound`); ProjectStateStore.requirement (else
     *    `RequirementNotFound`). Status not `locked`: `RequirementNotLocked` (a draft, or
     *    planned already: a change is a new requirement).
     * 2. Open work: unfinished tasks of the project, and locked requirements not planned yet.
     * 3. Small work (`onlyTaskOfSmallWork`): its one task, no agent. Else Agents.default (none:
     *    `AgentNotFound`) and Planner.askAgentForTasks in the project's repo.
     * 4. IdGenerator.make task for each key of the draft.
     * 5. One transaction: check again that the requirement is `locked`, and `TaskGraph.derive`
     *    again with the open tasks read now (V1); then task.planned for each task (the
     *    requirement's version, the facts in its spec) and task.edge.added for each derived
     *    edge. The requirement becomes `planned`. At Careful (`Permissions.autonomyOf`), also
     *    requirement.plan.approval.asked: it becomes `waiting_for_approval`, and no task of it
     *    starts until `approvePlan`.
     * On any failure nothing is stored. Returns the new tasks, in the order of the draft.
     */
    readonly planRequirement: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<
      ReadonlyArray<Task>,
      | ProjectNotFound
      | RequirementNotFound
      | RequirementNotLocked
      | PlanInProgress
      | AgentNotFound
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | AgentUsageLimitReached
      | InvalidPlan
      | ChangeError
    >
    /**
     * The last plan of each requirement that this daemon planned, for a screen that opens while the
     * agent plans or after it failed. In memory. Each change goes to `DaemonEvents`
     * (`PlanningProgressChanged`).
     */
    readonly planningProgress: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<PlanningProgress>>
    /**
     * The user approves the plan of a requirement that is `waiting_for_approval` (Careful):
     * requirement.plan.approved, and it is `planned`. Else `PlanNotWaitingForApproval`. To turn
     * a plan down, the user cancels or changes the requirement. Returns the requirement.
     */
    readonly approvePlan: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<
      Requirement,
      ProjectNotFound | RequirementNotFound | PlanNotWaitingForApproval | ChangeError
    >
    /** ProjectStateStore.tasks: every task of the project, oldest first. */
    readonly tasks: (project: ProjectId) => Effect.Effect<ReadonlyArray<Task>, StateError>
  }
>()("@agent-os/daemon/planning/Planning") {}
