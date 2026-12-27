import type { ProjectId, RequirementId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where "Cancel requirement" is: it asks once before it discards work. */
export type CancellingState =
  | { readonly _tag: "NotAsked" }
  | { readonly _tag: "WaitingForYes" }
  | { readonly _tag: "Cancelling" }
  | { readonly _tag: "Cancelled"; readonly discardedTaskCount: number }
  | { readonly _tag: "CancelFailed"; readonly reason: string }

export interface RequirementCancelling {
  readonly cancellingState: Accessor<CancellingState>
  readonly askToCancel: () => void
  readonly keepRequirement: () => void
  /** `requirement.cancel`: unfinished tasks are discarded, done tasks stay. */
  readonly cancelRequirement: () => void
}

/** "Cancel requirement" of a requirement that is locked or later, with the yes it needs first. */
export function createRequirementCancelling(
  project: ProjectId,
  id: RequirementId,
): RequirementCancelling {
  const daemon = useDaemonClientForChanges()
  const [cancellingState, setCancellingState] = createSignal<CancellingState>({ _tag: "NotAsked" })
  const cancelRequirement = async () => {
    if (cancellingState()._tag === "Cancelling") return
    setCancellingState({ _tag: "Cancelling" })
    try {
      const { discarded } = await askDaemon(
        daemon["requirement.cancel"]({ project, requirement: id }),
      )
      setCancellingState({ _tag: "Cancelled", discardedTaskCount: discarded.length })
    } catch (error) {
      setCancellingState({ _tag: "CancelFailed", reason: daemonErrorMessage(error) })
    }
  }
  return {
    cancellingState,
    askToCancel: () => setCancellingState({ _tag: "WaitingForYes" }),
    keepRequirement: () => setCancellingState({ _tag: "NotAsked" }),
    cancelRequirement: () => void cancelRequirement(),
  }
}
