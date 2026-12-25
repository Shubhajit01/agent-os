import type { RequirementDetail } from "@agent-os/domain"

/** One line of "Ready to lock": what is checked, and whether it holds. */
export interface ReadinessCheck {
  readonly label: string
  readonly holds: boolean
}

/** What the panel shows before a draft is locked. Only a structured form is required to lock. */
export const lockReadinessChecks = (detail: RequirementDetail): ReadonlyArray<ReadinessCheck> => {
  const form = detail.requirement.structured
  const hasGoal = (form?.goal.trim() ?? "") !== ""
  const criteriaCount = form?.acceptanceCriteria.length ?? 0
  const hasOutOfScope = (form?.outOfScope.length ?? 0) > 0
  const openPointCount = detail.openDiscussions.length
  return [
    { label: hasGoal ? "Goal is clear" : "No goal yet", holds: hasGoal },
    {
      label: `${criteriaCount} acceptance ${criteriaCount === 1 ? "criterion" : "criteria"}`,
      holds: criteriaCount > 0,
    },
    {
      label: hasOutOfScope ? "Out of scope is set" : "Nothing out of scope yet",
      holds: hasOutOfScope,
    },
    {
      label:
        openPointCount === 0
          ? "No open points"
          : `${openPointCount} open ${openPointCount === 1 ? "point" : "points"}`,
      holds: openPointCount === 0,
    },
  ]
}

/** `requirement.plan` takes a locked requirement; a planned one has its tasks already. */
export const canPlan = (detail: RequirementDetail): boolean =>
  detail.requirement.status === "locked"

/** `requirement.lock` takes a draft with a structured form. */
export const canLock = (detail: RequirementDetail): boolean =>
  detail.requirement.status === "draft" && detail.requirement.structured !== undefined
