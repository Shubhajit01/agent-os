import type { ProjectId, RequirementId } from "@agent-os/domain"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { approvedPlan } from "../utils/expected-requirements.ts"

export interface PlanApproval {
  /** `requirement.approvePlan`. The requirement shows as planned at once. */
  readonly approvePlan: () => void
}

/** The "Approve plan" button of a requirement that is `waiting_for_approval` (Careful: no task starts before it). */
export function createPlanApproval(project: ProjectId, id: RequirementId): PlanApproval {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  return {
    approvePlan: () =>
      changeAtOnce({
        expectedChanges: approvedPlan(project, id),
        save: daemon["requirement.approvePlan"]({ project, requirement: id }),
        whenNotSaved: showNoticeWhenNotSaved("The plan was not approved"),
      }),
  }
}
