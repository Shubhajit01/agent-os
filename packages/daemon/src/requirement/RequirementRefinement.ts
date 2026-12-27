import type {
  ChatTurnUpdate,
  NotStructured,
  ProjectId,
  ProjectNotFound,
  Requirement,
  RequirementCannotBeReplaced,
  RequirementId,
  RequirementLocked,
  RequirementMessage,
  RequirementMessageText,
  RequirementNotFound,
} from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type {
  AgentAuthRequired,
  AgentNotFound,
  AgentProtocolError,
  AgentStartError,
  AgentUsageLimitReached,
} from "../agent/index.ts"
import type { ChangeError, StateError } from "../state/index.ts"

/**
 * Refinement of a draft requirement: the user chats with an agent, and the agent turns the
 * chat into a structured requirement. Then the user locks it; a locked requirement never
 * changes (a change is a new requirement). Use case over `Projects`, `Agents`, `AgentRuntime`
 * and `ProjectStateStore`. Flows: docs/requirements.md.
 *
 * Each turn starts the agent and stops it at the end. The next turn resumes the agent's session, so
 * the agent does not read the chat and the code again. When it cannot, a new session starts from the
 * stored messages, so a draft goes on at any time, also after a daemon restart. Only the
 * user's messages and the agent's final replies are stored: no reasoning, no tool steps.
 */
export class RequirementRefinement extends Context.Service<
  RequirementRefinement,
  {
    /**
     * One turn, as a stream: `AgentWritingReply` each time the reply grows while the agent
     * writes, then `ChatTurnFinished` with the turn. The requirement must be a draft (else
     * `RequirementLocked`).
     * 1. ProjectStateStore.apply requirement.message (role user).
     * 2. Agents.default (none: `AgentNotFound`); AgentRuntime.open in the project's repo with
     *    access `read-only`.
     * 3. prompt: the new message in the session of the last reply (`RequirementChatSessions`);
     *    in a new session, the refinement instructions, the requirement text and all messages so far.
     *    With `outputSchema` = `RefinementTurn`. While the agent writes, the `reply` field so
     *    far goes out. Decode `TurnEnded.result` (bad JSON: the agent repairs it
     *    once, then `AgentProtocolError`; the user message stays, so the user can send again).
     * 4. One transaction: requirement.message (role agent, the reply), and requirement.shaped
     *    when the turn has a structured form, and the session for the next turn.
     * 5. `ChatTurnFinished`, after the commit. The agent stops when the stream ends.
     */
    readonly chat: (
      project: ProjectId,
      id: RequirementId,
      text: RequirementMessageText,
    ) => Stream.Stream<
      ChatTurnUpdate,
      | ProjectNotFound
      | RequirementNotFound
      | RequirementLocked
      | AgentNotFound
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | AgentUsageLimitReached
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
    /**
     * ProjectStateStore.apply requirement.discarded. Not a draft: `RequirementLocked`. Returns the
     * row, status `discarded`. An older requirement that the draft `replaces` goes on as before.
     */
    readonly discardDraft: (
      project: ProjectId,
      id: RequirementId,
    ) => Effect.Effect<Requirement, RequirementNotFound | RequirementLocked | ChangeError>
  }
>()("@agent-os/daemon/requirement/RequirementRefinement") {}
