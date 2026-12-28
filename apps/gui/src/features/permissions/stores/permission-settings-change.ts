import type { AutonomyLevel, PermissionRuleId, ProjectId } from "@agent-os/domain"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { levelOfProject, withoutRule } from "../utils/expected-permissions.ts"

export interface PermissionSettingsChange {
  /** `permission.setAutonomy`. */
  readonly chooseAutonomy: (project: ProjectId, autonomy: AutonomyLevel) => void
  /** `permission.revoke`. */
  readonly revokeRule: (rule: PermissionRuleId) => void
}

/** The level radios and the Revoke buttons of a project's Permissions tab. */
export function createPermissionSettingsChange(): PermissionSettingsChange {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  return {
    chooseAutonomy: (project, autonomy) =>
      changeAtOnce({
        expectedChanges: [levelOfProject(project, autonomy)],
        save: daemon["permission.setAutonomy"]({ project, autonomy }),
        whenNotSaved: showNoticeWhenNotSaved("The autonomy level did not change"),
      }),
    revokeRule: (rule) =>
      changeAtOnce({
        expectedChanges: [withoutRule(rule)],
        save: daemon["permission.revoke"]({ rule }),
        whenNotSaved: showNoticeWhenNotSaved("The rule was not revoked"),
      }),
  }
}
