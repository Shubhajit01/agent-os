import type { ProjectId, RequirementId } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where "Approve plan" is (Careful: no task starts before it). */
export type PlanApprovalState =
  | { readonly _tag: "WaitingForTheUser" }
  | { readonly _tag: "Approving" }
  | { readonly _tag: "Approved" }
  | { readonly _tag: "Failed"; readonly reason: string }

export interface PlanApproval {
  readonly planApprovalState: Accessor<PlanApprovalState>
  /** `requirement.approvePlan`. */
  readonly approvePlan: () => void
}

/** The "Approve plan" button of a requirement that is `waiting_for_approval`. */
export function createPlanApproval(project: ProjectId, id: RequirementId): PlanApproval {
  const daemon = useDaemonClientForChanges()
  const [planApprovalState, setPlanApprovalState] = createSignal<PlanApprovalState>({
    _tag: "WaitingForTheUser",
  })
  return {
    planApprovalState,
    approvePlan: () => {
      setPlanApprovalState({ _tag: "Approving" })
      askDaemon(
        daemon["requirement.approvePlan"]({ project, requirement: id }).pipe(Effect.asVoid),
      ).then(
        () => setPlanApprovalState({ _tag: "Approved" }),
        (error: unknown) => setPlanApprovalState({ _tag: "Failed", reason: String(error) }),
      )
    },
  }
}
