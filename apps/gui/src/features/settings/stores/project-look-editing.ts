import type { ProjectAppearance, ProjectId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

/** The project whose icon and color Settings edits now, with the look picked so far. */
export interface ProjectLookDraft {
  readonly project: ProjectId
  readonly appearance: ProjectAppearance
}

export interface ProjectLookEditing {
  /** `undefined` when no project's look is open. */
  readonly draft: Accessor<ProjectLookDraft | undefined>
  readonly start: (project: ProjectId, appearance: ProjectAppearance) => void
  readonly pick: (appearance: ProjectAppearance) => void
  readonly stop: () => void
}

/** "Icon and color" in Settings: one project at a time. */
export function createProjectLookEditing(): ProjectLookEditing {
  const [draft, setDraft] = createSignal<ProjectLookDraft | undefined>(undefined)
  return {
    draft,
    start: (project, appearance) => setDraft({ project, appearance }),
    pick: (appearance) =>
      setDraft((current) => (current === undefined ? undefined : { ...current, appearance })),
    stop: () => setDraft(undefined),
  }
}
