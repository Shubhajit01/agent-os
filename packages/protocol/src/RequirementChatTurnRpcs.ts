import { ChatTurnUpdate, ProjectId, RequirementId, RequirementMessageText } from "@agent-os/domain"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// The GUI shows the agent's reply while it writes. Handlers: the `requirement` feature. Not served
// yet; when it is, `requirement.chat` can become this RPC with the updates left out.

export const RequirementChatTurnRpcs = RpcGroup.make(
  /**
   * One chat turn of a draft, like `requirement.chat`, but the caller sees the reply as the agent
   * writes it. The stream starts with the turn, so no text is lost, and ends with
   * `ChatTurnFinished`. The stored chat stays the same: user messages and final replies only.
   */
  Rpc.make("requirement.chatTurn", {
    payload: { project: ProjectId, requirement: RequirementId, text: RequirementMessageText },
    success: ChatTurnUpdate,
    error: ApiError,
    stream: true,
  }),
)
