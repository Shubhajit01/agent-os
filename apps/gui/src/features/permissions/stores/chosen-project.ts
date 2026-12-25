import type { ProjectId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

export interface ChosenPermissionsProject {
  /** The project the user picked, or `undefined` before a pick (the page shows the first). */
  readonly pickedProject: Accessor<ProjectId | undefined>
  readonly pickProject: (project: ProjectId) => void
}

/** The project tab of the Permissions page: one project at a time, since levels differ. */
export function createChosenPermissionsProject(): ChosenPermissionsProject {
  const [pickedProject, setPickedProject] = createSignal<ProjectId | undefined>(undefined)
  return { pickedProject, pickProject: (project) => setPickedProject(() => project) }
}
