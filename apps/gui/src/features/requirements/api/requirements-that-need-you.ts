import type { ProjectId } from "@agent-os/domain"
import { type Accessor, createMemo } from "solid-js"
import type { NeedsYouItem } from "@/components/needs-you-cards.tsx"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"
import { requirementNumberAndName } from "@/lib/work-number-links.ts"
import { groupOfRequirement, requirementNote } from "../utils/requirement-groups.ts"
import { createRequirementOverview } from "./requirement-overview.ts"

/**
 * The requirements of `project` that wait for the user (a question, a plan to approve or start, a
 * failure), oldest first. Each opens the requirement's panel over Home. Read it under `Loading`.
 */
export function createRequirementsThatNeedYou(
  project: ProjectId,
): Accessor<ReadonlyArray<NeedsYouItem>> {
  const overview = createRequirementOverview(project)
  return createMemo(() =>
    overview()
      .rows.filter((row) => groupOfRequirement(row) === "WaitingForYou")
      .map((row) => ({
        key: row.requirement.id,
        whatItWaitsFor: requirementNote(row),
        title: requirementNumberAndName(row.requirement),
        href: projectHomeRequirementPanelPath(project, row.requirement.id),
      })),
  )
}
