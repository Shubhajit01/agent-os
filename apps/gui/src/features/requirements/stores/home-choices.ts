import type { DiscussionId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import type { RequirementGroupName } from "../utils/requirement-groups.ts"

export interface OpenQuestionChoice {
  /** The question shown open; the others are one line each. `undefined`: the first one. */
  readonly openQuestionId: Accessor<DiscussionId | undefined>
  readonly openQuestion: (id: DiscussionId) => void
}

/** Which open question Home shows in full. */
export function createOpenQuestionChoice(): OpenQuestionChoice {
  const [openQuestionId, setOpenQuestionId] = createSignal<DiscussionId | undefined>(undefined)
  return { openQuestionId, openQuestion: setOpenQuestionId }
}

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
