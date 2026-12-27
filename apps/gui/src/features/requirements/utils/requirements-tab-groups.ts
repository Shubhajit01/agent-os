import type { ProjectId } from "@agent-os/domain"
import { groupOfRequirement, type RequirementRow } from "./requirement-groups.ts"

/**
 * The groups of a project's Requirements tab: what happens next, in the order the tab shows them.
 * Home's `OnTrack` splits here into `Draft`, `BeingPlanned` (locked) and `Building` (planned, tasks at work).
 */
export type RequirementsTabGroupName =
  "WaitingForYou" | "Building" | "Draft" | "BeingPlanned" | "Done"

export interface RequirementsTabGroup {
  readonly name: RequirementsTabGroupName
  readonly rows: ReadonlyArray<RequirementRow>
}

const TAB_GROUP_ORDER: ReadonlyArray<RequirementsTabGroupName> = [
  "WaitingForYou",
  "Building",
  "Draft",
  "BeingPlanned",
  "Done",
]

/** What happens next to a requirement; `undefined` when Home does not show it either. */
export const tabGroupOfRequirement = (
  row: RequirementRow,
): RequirementsTabGroupName | undefined => {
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
): ReadonlyArray<RequirementsTabGroup> => {
  const shownRows = rows.filter((row) => row.project.id === project)
  return TAB_GROUP_ORDER.map((name) => ({
    name,
    rows: shownRows.filter((row) => tabGroupOfRequirement(row) === name),
  }))
}

/** The same requirements in one list: the order of the groups, so what waits for the user is first. */
export const requirementsInOneList = (
  rows: ReadonlyArray<RequirementRow>,
  project: ProjectId,
): ReadonlyArray<RequirementRow> =>
  groupRequirementsOfProject(rows, project).flatMap((group) => group.rows)
