import type { ProjectId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import type { ProjectChoice } from "../utils/requirements-page-groups.ts"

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
