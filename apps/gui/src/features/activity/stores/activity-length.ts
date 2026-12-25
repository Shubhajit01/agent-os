import { type Accessor, createSignal } from "solid-js"

const FIRST_LENGTH = 50
const MOST_THE_DAEMON_GIVES = 500

export interface ActivityLength {
  /** How many history entries of each project Activity loads. */
  readonly entriesPerProject: Accessor<number>
  /** Some older entries can still load (the daemon gives at most 500 at a time). */
  readonly canShowOlder: Accessor<boolean>
  readonly showOlder: () => void
}

/** "Show older" at the end of Activity: 50 more entries of each project each time. */
export function createActivityLength(): ActivityLength {
  const [entriesPerProject, setEntriesPerProject] = createSignal(FIRST_LENGTH)
  return {
    entriesPerProject,
    canShowOlder: () => entriesPerProject() < MOST_THE_DAEMON_GIVES,
    showOlder: () =>
      setEntriesPerProject((length) => Math.min(length + FIRST_LENGTH, MOST_THE_DAEMON_GIVES)),
  }
}
