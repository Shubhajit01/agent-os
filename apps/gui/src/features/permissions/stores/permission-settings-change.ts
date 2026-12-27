import type { AutonomyLevel, PermissionRuleId, ProjectId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where the user's last change of a level or a rule is. The page loads again when it saves. */
export type PermissionSettingsChangeState =
  | { readonly _tag: "NothingToSave" }
  | { readonly _tag: "Saving" }
  | { readonly _tag: "SaveFailed"; readonly reason: string }

export interface PermissionSettingsChange {
  readonly changeState: Accessor<PermissionSettingsChangeState>
  /** `permission.setAutonomy`. */
  readonly chooseAutonomy: (project: ProjectId, autonomy: AutonomyLevel) => void
  /** `permission.revoke`. */
  readonly revokeRule: (rule: PermissionRuleId) => void
}

/** The level radios and the Revoke buttons of a project's Permissions tab. */
export function createPermissionSettingsChange(): PermissionSettingsChange {
  const daemon = useDaemonClientForChanges()
  const [changeState, setChangeState] = createSignal<PermissionSettingsChangeState>({
    _tag: "NothingToSave",
  })
  const save = (request: Parameters<typeof askDaemon>[0]) => {
    setChangeState({ _tag: "Saving" })
    askDaemon(request).then(
      () => setChangeState({ _tag: "NothingToSave" }),
      (error: unknown) => setChangeState({ _tag: "SaveFailed", reason: String(error) }),
    )
  }
  return {
    changeState,
    chooseAutonomy: (project, autonomy) =>
      save(daemon["permission.setAutonomy"]({ project, autonomy })),
    revokeRule: (rule) => save(daemon["permission.revoke"]({ rule })),
  }
}
