import type { DiscussionId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

export interface ExpandedQuestion {
  /** The question shown in full; the others are one line each. `undefined`: the first one. */
  readonly expandedQuestionId: Accessor<DiscussionId | undefined>
  readonly expandQuestion: (id: DiscussionId) => void
}

/** Which of Home's open questions is shown in full. */
export function createExpandedQuestion(): ExpandedQuestion {
  const [expandedQuestionId, setExpandedQuestionId] = createSignal<DiscussionId | undefined>(
    undefined,
  )
  return { expandedQuestionId, expandQuestion: setExpandedQuestionId }
}
