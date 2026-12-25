import { ProjectId, RefinementTurn, RequirementId, RequirementMessageText } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// The GUI shows the agent's reply while it writes. Handlers: the `requirement` feature. Not served
// yet; when it is, `requirement.chat` can become this RPC with the updates left out.

/** The agent's reply so far: the whole text, not only the new part. */
export const AgentWritingReply = Schema.TaggedStruct("AgentWritingReply", {
  textSoFar: Schema.String,
})

/** The turn ended. The same answer as `requirement.chat` gives, and the last item of the stream. */
export const ChatTurnFinished = Schema.TaggedStruct("ChatTurnFinished", { turn: RefinementTurn })

export const ChatTurnUpdate = Schema.Union([AgentWritingReply, ChatTurnFinished])
export type ChatTurnUpdate = typeof ChatTurnUpdate.Type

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
