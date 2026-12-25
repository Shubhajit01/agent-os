import type { ProjectId } from "@agent-os/domain"
import type { RequirementRow } from "./requirement-groups.ts"

/** The groups of the Requirements page: what happens next, in the order the page shows them. */
export type RequirementsPageGroupName = "WaitingForYou" | "OnTrack" | "Draft" | "Locked" | "Done"

export interface RequirementsPageGroup {
  readonly name: RequirementsPageGroupName
  readonly rows: ReadonlyArray<RequirementRow>
}

const PAGE_GROUP_ORDER: ReadonlyArray<RequirementsPageGroupName> = [
  "WaitingForYou",
  "OnTrack",
  "Draft",
  "Locked",
  "Done",
]

/** What happens next to a requirement; `undefined` when the page does not show it (replaced, cancelled). */
export const pageGroupOfRequirement = (
  row: RequirementRow,
): RequirementsPageGroupName | undefined => {
  const { status } = row.requirement
  if (status === "replaced" || status === "cancelled") return undefined
  if (row.openQuestions.length > 0 || status === "failed" || status === "blocked") {
    return "WaitingForYou"
  }
  switch (status) {
    case "draft":
      return "Draft"
    case "locked":
      return "Locked"
    case "done":
      return "Done"
    default:
      return "OnTrack"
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

/** "2 of 5 done" or "Not planned", for the Tasks column. */
export const requirementTaskCount = (row: RequirementRow): string => {
  if (row.currentTasks.length > 0) {
    const done = row.currentTasks.filter((task) => task.status === "done").length
    return `${done} of ${row.currentTasks.length} done`
  }
  return "Not planned"
}
