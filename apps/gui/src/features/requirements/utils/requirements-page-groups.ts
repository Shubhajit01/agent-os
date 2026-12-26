import { type ProjectChoice, projectIsShown } from "@/lib/project-choice.ts"
import { groupOfRequirement, type RequirementRow } from "./requirement-groups.ts"

/**
 * The groups of the Requirements page: what happens next, in the order the page shows them.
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

/** Every group of the page, with the rows of the chosen project; empty groups stay, with no rows. */
export const groupRequirementsForPage = (
  rows: ReadonlyArray<RequirementRow>,
  choice: ProjectChoice,
): ReadonlyArray<RequirementsPageGroup> => {
  const shownRows = rows.filter((row) => projectIsShown(choice, row.project.id))
  return PAGE_GROUP_ORDER.map((name) => ({
    name,
    rows: shownRows.filter((row) => pageGroupOfRequirement(row) === name),
  }))
}
