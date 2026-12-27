import type { AgentName, ProjectId, RequirementId } from "@agent-os/domain"
import { Context, type Effect, type Option } from "effect"
import type { ResumableSession } from "../agent/index.ts"
import type { StateError } from "../state/index.ts"

/**
 * The agent session of each requirement chat, for the next reply. It only saves money: the stored
 * messages stay the source of the chat, and a chat with no session here starts a new one from them.
 */
export class RequirementChatSessions extends Context.Service<
  RequirementChatSessions,
  {
    /**
     * Gives the session and forgets it, so one session never gets two replies at once, and a reply
     * that fails is never continued. `None` too when it is a session of another agent.
     */
    readonly take: (
      project: ProjectId,
      requirement: RequirementId,
      agent: AgentName,
    ) => Effect.Effect<Option.Option<ResumableSession>, StateError>
    /** Replaces the one from before. Its agent must know every stored message of the chat. */
    readonly save: (
      project: ProjectId,
      requirement: RequirementId,
      agent: AgentName,
      session: ResumableSession,
    ) => Effect.Effect<void, StateError>
    readonly forget: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<void, StateError>
  }
>()("@agent-os/daemon/requirement/RequirementChatSessions") {}
