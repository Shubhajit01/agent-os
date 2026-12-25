import type { ProjectId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

/** The project a list shows: every project, or one. */
export type ProjectChoice =
  { readonly _tag: "AllProjects" } | { readonly _tag: "OneProject"; readonly project: ProjectId }

/** Whether a row of `project` shows under `choice`. */
export const projectIsShown = (choice: ProjectChoice, project: ProjectId): boolean =>
  choice._tag === "AllProjects" || choice.project === project

export interface ProjectChoiceTabs {
  readonly projectChoice: Accessor<ProjectChoice>
  readonly showAllProjects: () => void
  readonly showOneProject: (project: ProjectId) => void
}

/** The project tabs over a list: "All projects" at the start. */
export function createProjectChoiceTabs(): ProjectChoiceTabs {
  const [projectChoice, setProjectChoice] = createSignal<ProjectChoice>({ _tag: "AllProjects" })
  return {
    projectChoice,
    showAllProjects: () => setProjectChoice({ _tag: "AllProjects" }),
    showOneProject: (project) => setProjectChoice({ _tag: "OneProject", project }),
  }
}
