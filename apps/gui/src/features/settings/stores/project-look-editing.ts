import type { ProjectAppearance } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

export interface ProjectLookEditing {
  /** The look picked so far, or `undefined` when the picker is closed. */
  readonly pickedLook: Accessor<ProjectAppearance | undefined>
  readonly start: (savedLook: ProjectAppearance) => void
  readonly pick: (look: ProjectAppearance) => void
  readonly stop: () => void
}

/** "Change icon and color" on a project's Settings tab: the picker opens with the saved look. */
export function createProjectLookEditing(): ProjectLookEditing {
  const [pickedLook, setPickedLook] = createSignal<ProjectAppearance | undefined>(undefined)
  return {
    pickedLook,
    start: (savedLook) => setPickedLook(savedLook),
    pick: (look) => setPickedLook((current) => (current === undefined ? undefined : look)),
    stop: () => setPickedLook(undefined),
  }
}
