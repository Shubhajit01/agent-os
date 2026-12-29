import {
  AgentEffortLimit,
  AgentModelChoice,
  ProjectChatMessage,
  ProjectChatMessageId,
  ProjectChatPage,
  ProjectChatReplyState,
  ProjectChatText,
  ProjectId,
  ProposalCard,
  ProposalCardId,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// The chat with a project on its Home (docs/project-chat.md).

export const ProjectChatRpcs = RpcGroup.make(
  /** The newest messages, oldest first, or those before `before`. */
  Rpc.make("projectChat.messages", {
    payload: { project: ProjectId, before: Schema.optionalKey(ProjectChatMessageId) },
    success: ProjectChatPage,
    error: ApiError,
  }),
  /** Stores the user's message and starts the reply. It returns before the reply ends. */
  Rpc.make("projectChat.send", {
    payload: {
      project: ProjectId,
      text: ProjectChatText,
      /** The model and effort that the user chose for the chat. Absent: the agent's setting. */
      modelChoice: Schema.optionalKey(AgentModelChoice),
      effortLimit: Schema.optionalKey(AgentEffortLimit),
    },
    success: ProjectChatMessage,
    error: ApiError,
  }),
  Rpc.make("projectChat.tryReplyAgain", {
    payload: { project: ProjectId },
    error: ApiError,
  }),
  Rpc.make("projectChat.stopReply", { payload: { project: ProjectId } }),
  /**
   * The user's click on a card: it makes the change once. A card whose subject changed comes back
   * `OutOfDate`, and nothing else changes. When the change fails, `code` is the tag of its error,
   * and the card still waits.
   */
  Rpc.make("projectChat.confirmCard", {
    payload: { card: ProposalCardId },
    success: ProposalCard,
    error: ApiError,
  }),
  Rpc.make("projectChat.declineCard", {
    payload: { card: ProposalCardId },
    success: ProposalCard,
    error: ApiError,
  }),
  /** What the chat does with the last message now, then each change of it. */
  Rpc.make("projectChat.watchReply", {
    payload: { project: ProjectId },
    success: ProjectChatReplyState,
    error: ApiError,
    stream: true,
  }),
)
