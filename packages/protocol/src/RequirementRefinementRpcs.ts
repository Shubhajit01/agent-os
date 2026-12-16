import {
  ProjectId,
  RefinementTurn,
  Requirement,
  RequirementId,
  RequirementMessage,
  RequirementMessageText,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 5b: a draft requirement is shaped in a chat with an agent, then locked
// (docs/requirement-refinement.md). Served when the handlers exist.

export const RequirementRefinementRpcs = RpcGroup.make(
  /**
   * `agent-os req chat <id> "<text>"` (and the first turn of `req add`): one turn. The answer
   * comes at the end of the turn; a stream of agent updates can come with the GUI.
   */
  Rpc.make("requirement.chat", {
    payload: { project: ProjectId, requirement: RequirementId, text: RequirementMessageText },
    success: RefinementTurn,
    error: ApiError,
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
)
