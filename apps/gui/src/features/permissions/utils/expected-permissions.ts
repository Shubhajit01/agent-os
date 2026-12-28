import type {
  AutonomyLevel,
  PermissionOverview,
  PermissionRequestId,
  PermissionRuleId,
  ProjectId,
} from "@agent-os/domain"
import { expectedChangeOf } from "@/lib/expected-changes.ts"
import { projectPermissionsQuestion } from "../api/permission-overviews.ts"

const changeOfEachOverview = (
  change: (overview: PermissionOverview, project: ProjectId) => PermissionOverview,
) =>
  expectedChangeOf(projectPermissionsQuestion, (all) =>
    all.map((permissions) => ({
      ...permissions,
      overview: change(permissions.overview, permissions.project.id),
    })),
  )

export const levelOfProject = (chosenProject: ProjectId, autonomy: AutonomyLevel) =>
  changeOfEachOverview((overview, project) =>
    project === chosenProject ? { ...overview, autonomy } : overview,
  )

export const withoutRule = (revoked: PermissionRuleId) =>
  changeOfEachOverview((overview) => ({
    ...overview,
    rules: overview.rules.filter((rule) => rule.id !== revoked),
  }))

export const withoutWaitingToolCall = (answered: PermissionRequestId) =>
  changeOfEachOverview((overview) => ({
    ...overview,
    waitingRequests: overview.waitingRequests.filter((request) => request.id !== answered),
  }))
