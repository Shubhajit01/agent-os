import type { ProjectId } from "@agent-os/domain"
import { groupOfRequirement, type RequirementRow } from "./requirement-groups.ts"

/**
 * The groups of the Requirements page: what happens next, in the order the page shows them.
 * Home's `OnTrack` splits here into `Draft`, `Locked` and `Building` (planned, tasks at work).
 */
export type RequirementsPageGroupName = "WaitingForYou" | "Building" | "Draft" | "Locked" | "Done"

export interface RequirementsPageGroup {
  readonly name: RequirementsPageGroupName
  readonly rows: ReadonlyArray<RequirementRow>
}

const PAGE_GROUP_ORDER: ReadonlyArray<RequirementsPageGroupName> = [
  "WaitingForYou",
  "Building",
  "Draft",
  "Locked",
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
      return "Locked"
    default:
      return "Building"
  }
}

/** The project a requirement list shows: every project, or one. */
export type ProjectChoice =
  { readonly _tag: "AllProjects" } | { readonly _tag: "OneProject"; readonly project: ProjectId }

/** Every group of the page, with the rows of the chosen project; empty groups stay, with no rows. */
export const groupRequirementsForPage = (
  rows: ReadonlyArray<RequirementRow>,
  choice: ProjectChoice,
): ReadonlyArray<RequirementsPageGroup> => {
  const shownRows = rows.filter(
    (row) => choice._tag === "AllProjects" || row.project.id === choice.project,
  )
  return PAGE_GROUP_ORDER.map((name) => ({
    name,
    rows: shownRows.filter((row) => pageGroupOfRequirement(row) === name),
  }))
}
