import {
  ChatTurnUpdate,
  ProjectId,
  Requirement,
  RequirementId,
  RequirementMessage,
  RequirementMessageText,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 5b: a draft requirement is shaped in a chat with an agent, then locked or discarded
// (docs/requirements.md).

export const RequirementRefinementRpcs = RpcGroup.make(
  /**
   * One chat turn of a draft: the GUI chat, `agent-os req chat <id> "<text>"` and the first turn
   * of `req add`. The caller sees the reply as the agent writes it (`AgentWritingReply`); the
   * stream ends with `ChatTurnFinished`. The CLI reads only that last item. The stored chat is
   * the same: user messages and final replies only.
   */
  Rpc.make("requirement.chatTurn", {
    payload: { project: ProjectId, requirement: RequirementId, text: RequirementMessageText },
    success: ChatTurnUpdate,
    error: ApiError,
    stream: true,
  }),
  /** `agent-os req log <id>`: the chat so far, oldest first. */
  Rpc.make("requirement.messages", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: Schema.Array(RequirementMessage),
    error: ApiError,
  }),
  /** `agent-os req lock <id>`: a draft with a structured form becomes `locked`. */
  Rpc.make("requirement.lock", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: Requirement,
    error: ApiError,
  }),
  /** A draft that the user no longer wants becomes `discarded`. Only in the GUI. */
  Rpc.make("requirement.discardDraft", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: Requirement,
    error: ApiError,
  }),
)
