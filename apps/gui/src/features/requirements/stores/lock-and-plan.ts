import type { ProjectId, RequirementId } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorCodeOf } from "@/lib/daemon-error-code.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/**
 * Where the user's last press of "Lock and plan" or "Plan again" is. Only this panel knows it. How the
 * plan itself goes comes from the daemon (`RequirementPlanning`), so it is there after a reload too.
 */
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

/**
 * An error with a code came from the daemon, so its state (`RequirementPlanning`) shows it: the plan
 * failed, or another plan runs. Without a code, the daemon did not answer and only this tab knows.
 */
const daemonAlreadyShowsWhyThereIsNoPlan = (error: unknown) =>
  daemonErrorCodeOf(error) !== undefined

/** The "Lock and plan" button of a draft, and "Plan the tasks" or "Plan again" of a locked one. */
export function createLockAndPlan(project: ProjectId, id: RequirementId): LockAndPlan {
  const daemon = useDaemonClientForChanges()
  const [lockAndPlanState, setLockAndPlanState] = createSignal<LockAndPlanState>({
    _tag: "NotStarted",
  })

  const planRequirement = async () => {
    setLockAndPlanState({ _tag: "Planning" })
    try {
      await askDaemon(daemon["requirement.plan"]({ project, requirement: id }).pipe(Effect.asVoid))
      setLockAndPlanState({ _tag: "Planned" })
    } catch (error) {
      if (!daemonAlreadyShowsWhyThereIsNoPlan(error)) throw error
      setLockAndPlanState({ _tag: "NotStarted" })
    }
  }

  const lockRequirement = async () => {
    setLockAndPlanState({ _tag: "Locking" })
    await askDaemon(daemon["requirement.lock"]({ project, requirement: id }))
  }

  const runShowingFailure = (steps: () => Promise<void>) => {
    steps().catch((error: unknown) =>
      setLockAndPlanState({ _tag: "Failed", reason: daemonErrorMessage(error) }),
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
