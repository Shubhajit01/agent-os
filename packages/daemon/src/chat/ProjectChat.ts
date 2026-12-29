import type {
  ModelSettingsOfRequirement,
  ProjectChatMessage,
  ProjectChatMessageId,
  ProjectChatPage,
  ProjectChatReplyState,
  ProjectChatText,
  ProjectId,
  ProjectNotFound,
} from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type { AgentNotFound } from "../agent/index.ts"
import type { StateError } from "../state/index.ts"
import type { AgentStillWritesReply, NoMessageWithoutReply } from "./Errors.ts"

/**
 * The chat with a project on its Home (docs/plans/project-chat.md). The default agent answers, with
 * `read-only` access to the user's folder and the tools of Agent OS. The stored messages are the
 * chat; the agent's session only saves money, so a lost session loses nothing.
 */
export class ProjectChat extends Context.Service<
  ProjectChat,
  {
    /**
     * Stores the user's message and starts the reply. It returns before the reply ends. The reply
     * goes on when the caller leaves. With no agent, nothing is stored.
     */
    readonly send: (
      project: ProjectId,
      text: ProjectChatText,
      /** The model and effort that the user chose for the chat. Absent: the agent's setting. */
      modelSettings?: ModelSettingsOfRequirement,
    ) => Effect.Effect<
      ProjectChatMessage,
      ProjectNotFound | AgentNotFound | AgentStillWritesReply | StateError
    >
    /** Starts the reply to the last message again, after `ReplyDidNotFinish`. */
    readonly tryReplyAgain: (
      project: ProjectId,
    ) => Effect.Effect<
      void,
      ProjectNotFound | AgentNotFound | AgentStillWritesReply | NoMessageWithoutReply | StateError
    >
    /** Stops the reply. What the tools did before stays. Nothing happens when no reply runs. */
    readonly stopReply: (project: ProjectId) => Effect.Effect<void>
    /** The newest messages, or those before `before`. */
    readonly messages: (
      project: ProjectId,
      before?: ProjectChatMessageId,
    ) => Effect.Effect<ProjectChatPage, ProjectNotFound | StateError>
    /** The state now, then each change of it, until the caller closes the stream. */
    readonly watchReply: (
      project: ProjectId,
    ) => Stream.Stream<ProjectChatReplyState, ProjectNotFound | StateError>
  }
>()("@agent-os/daemon/chat/ProjectChat") {}
