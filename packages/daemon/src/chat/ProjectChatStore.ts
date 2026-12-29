import {
  AgentName,
  type ProjectChatContent,
  type ProjectChatMessage,
  ProjectChatMessageId,
  type ProjectChatPage,
  type ProjectId,
  type ProposalCard,
  type ProposalCardId,
} from "@agent-os/domain"
import { Context, type Effect, type Option, Schema } from "effect"
import { ResumableSession } from "../agent/index.ts"
import type { StateError } from "../state/index.ts"

/** The agent session of a project chat, for the next reply. */
export const ProjectChatSession = Schema.Struct({
  agent: AgentName,
  session: ResumableSession,
  savedAt: Schema.DateTimeUtcFromString,
  /** How many tokens the last call to the model read, if the agent says it. */
  tokensInContext: Schema.optionalKey(Schema.Int),
  /** The last message that the agent knows: its own reply. */
  knowsUpTo: ProjectChatMessageId,
})
export type ProjectChatSession = typeof ProjectChatSession.Type

/** The stored chat of each project, and the agent session that continues it. */
export class ProjectChatStore extends Context.Service<
  ProjectChatStore,
  {
    /** Stores one message. The caller publishes `ProjectChatChanged` after the commit. */
    readonly append: (
      project: ProjectId,
      content: ProjectChatContent,
    ) => Effect.Effect<ProjectChatMessage, StateError>
    /** The card with this ID and its project. `None`: no such card, or its project is forgotten. */
    readonly findCard: (
      card: ProposalCardId,
    ) => Effect.Effect<
      Option.Option<{ readonly project: ProjectId; readonly card: ProposalCard }>,
      StateError
    >
    /** The cards of the project that wait for the user. */
    readonly waitingCards: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<ProposalCard>, StateError>
    /** Stores the new status of a card in its message. */
    readonly saveCard: (card: ProposalCard) => Effect.Effect<void, StateError>
    /** The newest messages, or those before `before`, oldest first. */
    readonly page: (
      project: ProjectId,
      before?: ProjectChatMessageId,
    ) => Effect.Effect<ProjectChatPage, StateError>
    /**
     * The last message of the user that has no `AgentReply` after it, and everything that came
     * after it. `None`: no message of the user waits for a reply.
     */
    readonly messagesSinceUnansweredMessage: (
      project: ProjectId,
    ) => Effect.Effect<Option.Option<ReadonlyArray<ProjectChatMessage>>, StateError>
    readonly messagesAfter: (
      project: ProjectId,
      message: ProjectChatMessageId,
    ) => Effect.Effect<ReadonlyArray<ProjectChatMessage>, StateError>
    /**
     * Gives the session and forgets it, so one session never gets two replies at once, and a reply
     * that fails is never continued.
     */
    readonly takeSession: (
      project: ProjectId,
    ) => Effect.Effect<Option.Option<ProjectChatSession>, StateError>
    readonly saveSession: (
      project: ProjectId,
      session: ProjectChatSession,
    ) => Effect.Effect<void, StateError>
  }
>()("@agent-os/daemon/chat/ProjectChatStore") {}
