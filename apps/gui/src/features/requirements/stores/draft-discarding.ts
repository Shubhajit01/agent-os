import { type ProjectId, type Requirement, requirementDisplayName } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { withoutDraft } from "../utils/expected-requirements.ts"

/** Where "Discard draft" is: it asks once, because a discarded draft does not come back. */
export type DiscardingState = "NotAsked" | "WaitingForYes"

export interface DraftDiscarding {
  readonly discardingState: Accessor<DiscardingState>
  readonly askToDiscard: () => void
  readonly keepDraft: () => void
  /** `requirement.discardDraft`. The draft leaves the lists at once. */
  readonly discardDraft: () => void
}

/** "Discard draft" of a requirement that is not locked yet. */
export function createDraftDiscarding(
  project: ProjectId,
  draft: Accessor<Requirement>,
  onDiscarded: () => void = () => {},
): DraftDiscarding {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  const [discardingState, setDiscardingState] = createSignal<DiscardingState>("NotAsked")
  return {
    discardingState,
    askToDiscard: () => setDiscardingState("WaitingForYes"),
    keepDraft: () => setDiscardingState("NotAsked"),
    discardDraft: () => {
      const { id } = draft()
      const name = requirementDisplayName(draft())
      setDiscardingState("NotAsked")
      changeAtOnce({
        expectedChanges: withoutDraft(project, id),
        save: daemon["requirement.discardDraft"]({ project, requirement: id }),
        whenNotSaved: showNoticeWhenNotSaved(`"${name}" was not discarded`),
      })
      onDiscarded()
    },
  }
}
