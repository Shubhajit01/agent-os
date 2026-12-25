import { createSignal } from "solid-js"

export interface GroupFolding<GroupName extends string> {
  readonly isFolded: (group: GroupName) => boolean
  readonly toggleFolding: (group: GroupName) => void
}

/** Which groups of a list are folded. `foldedAtStart`: the groups that start folded. */
export function createGroupFolding<GroupName extends string>(
  foldedAtStart: ReadonlyArray<GroupName>,
): GroupFolding<GroupName> {
  const [foldedGroups, setFoldedGroups] = createSignal<ReadonlySet<GroupName>>(
    new Set(foldedAtStart),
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
