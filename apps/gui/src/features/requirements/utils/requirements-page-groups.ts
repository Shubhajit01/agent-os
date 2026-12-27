import type { ProjectId } from "@agent-os/domain"
import { groupOfRequirement, type RequirementRow } from "./requirement-groups.ts"

/**
 * The groups of a project's Requirements tab: what happens next, in the order the tab shows them.
 * Home's `OnTrack` splits here into `Draft`, `BeingPlanned` (locked) and `Building` (planned, tasks at work).
 */
export type RequirementsPageGroupName =
  "WaitingForYou" | "Building" | "Draft" | "BeingPlanned" | "Done"

export interface RequirementsPageGroup {
  readonly name: RequirementsPageGroupName
  readonly rows: ReadonlyArray<RequirementRow>
}

const PAGE_GROUP_ORDER: ReadonlyArray<RequirementsPageGroupName> = [
  "WaitingForYou",
  "Building",
  "Draft",
  "BeingPlanned",
  "Done",
]

/** What happens next to a requirement; `undefined` when Home does not show it either. */
export const pageGroupOfRequirement = (
  row: RequirementRow,
): RequirementsPageGroupName | undefined => {
  const homeGroup = groupOfRequirement(row)
  if (homeGroup !== "OnTrack") return homeGroup
  switch (row.requirement.status) {
    case "draft":
      return "Draft"
    case "locked":
      return "BeingPlanned"
    default:
      return "Building"
  }
}

/** Every group of the tab, with the rows of `project`; empty groups stay, with no rows. */
export const groupRequirementsOfProject = (
  rows: ReadonlyArray<RequirementRow>,
  project: ProjectId,
): ReadonlyArray<RequirementsPageGroup> => {
  const shownRows = rows.filter((row) => row.project.id === project)
  return PAGE_GROUP_ORDER.map((name) => ({
    name,
    rows: shownRows.filter((row) => pageGroupOfRequirement(row) === name),
  }))
}
