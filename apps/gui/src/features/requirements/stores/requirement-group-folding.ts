import { createSignal } from "solid-js"
import type { RequirementGroupName } from "../utils/requirement-groups.ts"

export interface RequirementGroupFolding {
  readonly isFolded: (group: RequirementGroupName) => boolean
  readonly toggleFolding: (group: RequirementGroupName) => void
}

/** Which requirement groups are folded. "Done" starts folded. */
export function createRequirementGroupFolding(): RequirementGroupFolding {
  const [foldedGroups, setFoldedGroups] = createSignal<ReadonlySet<RequirementGroupName>>(
    new Set(["Done"]),
  )
  return {
    isFolded: (group) => foldedGroups().has(group),
    toggleFolding: (group) =>
      setFoldedGroups((folded) => {
        const next = new Set(folded)
        if (next.has(group)) next.delete(group)
        else next.add(group)
        return next
      }),
  }
}
