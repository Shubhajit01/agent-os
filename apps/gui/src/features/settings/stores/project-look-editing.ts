import type { ProjectAppearance, ProjectId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { expectedChangeOf } from "@/lib/expected-changes.ts"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { projectListQuestion } from "@/lib/project-list.ts"
import { projectOfSettingsQuestion } from "../api/project-of-settings.ts"

export interface ProjectLookEditing {
  /** The look picked so far, or `undefined` when the picker is closed. */
  readonly pickedLook: Accessor<ProjectAppearance | undefined>
  readonly start: (savedLook: ProjectAppearance) => void
  readonly pick: (look: ProjectAppearance) => void
  readonly stop: () => void
  /** `project.setAppearance`. The picker closes, and the app shows the new look at once. */
  readonly savePickedLook: () => void
}

const lookOfProject = (project: ProjectId, appearance: ProjectAppearance) => [
  expectedChangeOf(projectListQuestion, (projects) =>
    projects.map((shown) => (shown.id === project ? { ...shown, appearance } : shown)),
  ),
  expectedChangeOf(
    projectOfSettingsQuestion(project),
    (shown) => shown && { ...shown, appearance },
  ),
]

/** "Change icon and color" on a project's Settings tab: the picker opens with the saved look. */
export function createProjectLookEditing(project: ProjectId): ProjectLookEditing {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  const [pickedLook, setPickedLook] = createSignal<ProjectAppearance | undefined>(undefined)
  return {
    pickedLook,
    start: (savedLook) => setPickedLook(savedLook),
    pick: (look) => setPickedLook((current) => (current === undefined ? undefined : look)),
    stop: () => setPickedLook(undefined),
    savePickedLook: () => {
      const appearance = pickedLook()
      if (appearance === undefined) return
      setPickedLook(undefined)
      changeAtOnce({
        expectedChanges: lookOfProject(project, appearance),
        save: daemon["project.setAppearance"]({ project, appearance }),
        whenNotSaved: showNoticeWhenNotSaved("The icon and color did not change"),
      })
    },
  }
}
