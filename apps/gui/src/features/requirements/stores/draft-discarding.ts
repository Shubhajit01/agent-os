import type { ProjectId, RequirementId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where "Discard draft" is: it asks once, because a discarded draft does not come back. */
export type DiscardingState =
  | { readonly _tag: "NotAsked" }
  | { readonly _tag: "WaitingForYes" }
  | { readonly _tag: "Discarding" }
  | { readonly _tag: "DiscardFailed"; readonly reason: string }

export interface DraftDiscarding {
  readonly discardingState: Accessor<DiscardingState>
  readonly askToDiscard: () => void
  readonly keepDraft: () => void
  /** `requirement.discardDraft`. */
  readonly discardDraft: () => void
}

/** "Discard draft" of a requirement that is not locked yet. */
export function createDraftDiscarding(
  project: ProjectId,
  id: RequirementId,
  onDiscarded: () => void = () => {},
): DraftDiscarding {
  const daemon = useDaemonClientForChanges()
  const [discardingState, setDiscardingState] = createSignal<DiscardingState>({ _tag: "NotAsked" })
  const discardDraft = async () => {
    if (discardingState()._tag === "Discarding") return
    setDiscardingState({ _tag: "Discarding" })
    try {
      await askDaemon(daemon["requirement.discardDraft"]({ project, requirement: id }))
      setDiscardingState({ _tag: "NotAsked" })
      onDiscarded()
    } catch (error) {
      setDiscardingState({ _tag: "DiscardFailed", reason: daemonErrorMessage(error) })
    }
  }
  return {
    discardingState,
    askToDiscard: () => setDiscardingState({ _tag: "WaitingForYes" }),
    keepDraft: () => setDiscardingState({ _tag: "NotAsked" }),
    discardDraft: () => void discardDraft(),
  }
}
