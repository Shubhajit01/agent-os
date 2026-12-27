import { MOST_HISTORY_ENTRIES_IN_ONE_PAGE } from "@agent-os/protocol"
import { type Accessor, createSignal } from "solid-js"

export const ENTRIES_EACH_STEP = 50

export interface EntriesPerProjectLimit {
  /** How many history entries of each project Activity loads. */
  readonly entriesPerProject: Accessor<number>
  /** The limit can still grow: one page holds at most `MOST_HISTORY_ENTRIES_IN_ONE_PAGE`. */
  readonly canShowOlder: Accessor<boolean>
  readonly showOlder: () => void
}

/** "Show older" at the end of Activity: 50 more entries of each project each time. */
export function createEntriesPerProjectLimit(): EntriesPerProjectLimit {
  const [entriesPerProject, setEntriesPerProject] = createSignal(ENTRIES_EACH_STEP)
  return {
    entriesPerProject,
    canShowOlder: () => entriesPerProject() < MOST_HISTORY_ENTRIES_IN_ONE_PAGE,
    showOlder: () =>
      setEntriesPerProject((limit) =>
        Math.min(limit + ENTRIES_EACH_STEP, MOST_HISTORY_ENTRIES_IN_ONE_PAGE),
      ),
  }
}
