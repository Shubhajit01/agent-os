import type {
  NotStructured,
  ProjectId,
  ProjectNotFound,
  RefinementTurn,
  Requirement,
  RequirementCannotBeReplaced,
  RequirementId,
  RequirementLocked,
  RequirementMessage,
  RequirementMessageText,
  RequirementNotFound,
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
 * Refinement of a draft requirement: the user chats with an agent, and the agent turns the
 * chat into a structured requirement. Then the user locks it; a locked requirement never
 * changes (a change is a new requirement). Use case over `Projects`, `Agents`, `AgentRuntime`
 * and `ProjectStateStore`. Flows: docs/requirements.md.
 *
 * Each turn opens a new agent session and closes it at the end: the stored messages give the
 * agent the context, so a draft resumes at any time, also after a daemon restart. Only the
 * user's messages and the agent's final replies are stored: no reasoning, no tool steps.
 */
export class RequirementRefinement extends Context.Service<
  RequirementRefinement,
  {
    /**
     * One turn. The requirement must be a draft (else `RequirementLocked`).
     * 1. ProjectStateStore.apply requirement.message (role user).
     * 2. Agents.default (none: `AgentNotFound`); AgentRuntime.open in the project's repo with
     *    access `read-only`.
     * 3. prompt: the refinement instructions, the requirement text and all messages so far,
     *    with `outputSchema` = `RefinementTurn`. Decode `TurnEnded.result` (bad JSON:
     *    `AgentProtocolError`; the user message stays, so the user can send again).
     * 4. One transaction: requirement.message (role agent, the reply), and requirement.shaped
     *    when the turn has a structured form.
     * The agent stops when the turn ends.
     */
    readonly chat: (
      project: ProjectId,
      id: RequirementId,
      text: RequirementMessageText,
    ) => Effect.Effect<
      RefinementTurn,
      | ProjectNotFound
      | RequirementNotFound
      | RequirementLocked
      | AgentNotFound
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | ChangeError
    >
    /** ProjectStateStore.requirement (else `RequirementNotFound`), then its messages, oldest first. */
    readonly messages: (
      project: ProjectId,
      id: RequirementId,
    ) => Effect.Effect<ReadonlyArray<RequirementMessage>, RequirementNotFound | StateError>
    /**
     * ProjectStateStore.apply requirement.locked. Not a draft: `RequirementLocked`. No
     * structured form yet: `NotStructured`. Returns the row, status `locked`. No agent call.
     * When it `replaces` an older requirement: in the same transaction,
     * ChangeManager.discardWorkOfReplacedRequirement (slice 8). The old one is no longer
     * replaceable: `RequirementCannotBeReplaced`, and nothing is locked.
     */
    readonly lock: (
      project: ProjectId,
      id: RequirementId,
    ) => Effect.Effect<
      Requirement,
      | RequirementNotFound
      | RequirementLocked
      | NotStructured
      | RequirementCannotBeReplaced
      | ChangeError
    >
  }
>()("@agent-os/daemon/requirement/RequirementRefinement") {}
