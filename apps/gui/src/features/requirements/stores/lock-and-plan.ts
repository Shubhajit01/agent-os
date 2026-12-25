import type { ProjectId, RequirementId } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/** Where "Lock and plan" is. Planning is one agent turn, so it can take a while. */
export type LockAndPlanState =
  | { readonly _tag: "NotStarted" }
  | { readonly _tag: "Locking" }
  | { readonly _tag: "Planning" }
  | { readonly _tag: "Planned" }
  | { readonly _tag: "Failed"; readonly reason: string }

export interface LockAndPlan {
  readonly lockAndPlanState: Accessor<LockAndPlanState>
  /** `requirement.lock`, then `requirement.plan`. */
  readonly lockAndPlan: () => void
  /** `requirement.plan` only: for a locked requirement whose planning failed or never ran. */
  readonly planLockedRequirement: () => void
}

/** The "Lock and plan" button of a draft, and "Plan" for a locked requirement. */
export function createLockAndPlan(project: ProjectId, id: RequirementId): LockAndPlan {
  const daemon = useDaemonClient()
  const [lockAndPlanState, setLockAndPlanState] = createSignal<LockAndPlanState>({
    _tag: "NotStarted",
  })

  const planRequirement = async () => {
    setLockAndPlanState({ _tag: "Planning" })
    await askDaemon(daemon["requirement.plan"]({ project, requirement: id }).pipe(Effect.asVoid))
    setLockAndPlanState({ _tag: "Planned" })
  }

  const lockRequirement = async () => {
    setLockAndPlanState({ _tag: "Locking" })
    await askDaemon(daemon["requirement.lock"]({ project, requirement: id }))
  }

  const runShowingFailure = (steps: () => Promise<void>) => {
    steps().catch((error: unknown) =>
      setLockAndPlanState({ _tag: "Failed", reason: String(error) }),
    )
  }

  return {
    lockAndPlanState,
    lockAndPlan: () =>
      runShowingFailure(async () => {
        await lockRequirement()
        await planRequirement()
      }),
    planLockedRequirement: () => runShowingFailure(planRequirement),
  }
}
