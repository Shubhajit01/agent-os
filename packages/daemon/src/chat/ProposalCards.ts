import type { ProjectId, ProposalCard, ProposalCardId, ProposedChange } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { StateError } from "../state/index.ts"
import type {
  ProposalCardNotFound,
  ProposalCardNotWaiting,
  ProposedChangeFailed,
} from "./Errors.ts"

/**
 * The cards on which the user confirms a change that the agent proposes
 * (docs/plans/project-chat.md). The agent reads code and logs that other people wrote, so it never
 * makes these changes itself: no tool of the agent calls `confirm`.
 */
export class ProposalCards extends Context.Service<
  ProposalCards,
  {
    /** Puts a card in the chat. It changes nothing else. */
    readonly propose: (
      project: ProjectId,
      change: ProposedChange,
    ) => Effect.Effect<ProposalCard, StateError>
    /**
     * The user's click. It makes the change through the use case of the normal page, once. When the
     * subject of the card changed since then, the card becomes `OutOfDate` and nothing else changes.
     */
    readonly confirm: (
      card: ProposalCardId,
    ) => Effect.Effect<
      ProposalCard,
      ProposalCardNotFound | ProposalCardNotWaiting | ProposedChangeFailed | StateError
    >
    readonly decline: (
      card: ProposalCardId,
    ) => Effect.Effect<ProposalCard, ProposalCardNotFound | ProposalCardNotWaiting | StateError>
  }
>()("@agent-os/daemon/chat/ProposalCards") {}
