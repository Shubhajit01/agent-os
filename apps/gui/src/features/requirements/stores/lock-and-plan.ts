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
  readonly lockAndPlan: () => Promise<void>
}

/** The "Lock and plan" button of a draft. */
export function createLockAndPlan(project: ProjectId, id: RequirementId): LockAndPlan {
  const daemon = useDaemonClient()
  const [lockAndPlanState, setLockAndPlanState] = createSignal<LockAndPlanState>({
    _tag: "NotStarted",
  })

  const lockAndPlan = async () => {
    setLockAndPlanState({ _tag: "Locking" })
    try {
      await askDaemon(daemon["requirement.lock"]({ project, requirement: id }))
      setLockAndPlanState({ _tag: "Planning" })
      await askDaemon(daemon["requirement.plan"]({ project, requirement: id }).pipe(Effect.asVoid))
      setLockAndPlanState({ _tag: "Planned" })
    } catch (error) {
      setLockAndPlanState({ _tag: "Failed", reason: String(error) })
    }
  }

  return { lockAndPlanState, lockAndPlan }
}
