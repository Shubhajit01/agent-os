import type { ProjectId } from "@agent-os/domain"
import { type RouteSectionProps, useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { AppRunControls } from "@/features/app-run/components/app-run-controls.tsx"
import { ProjectPageFrame } from "@/features/projects/components/project-page-frame.tsx"

/** A project's page, with its tabs and its Run button. The open tab is a child route. */
export function ProjectPage(props: RouteSectionProps) {
  const params = useParams<{ project: string }>()
  return (
    <ProjectPageFrame
      project={params.project as ProjectId}
      actions={
        <Show when={params.project as ProjectId} keyed>
          {(project) => <AppRunControls project={project} />}
        </Show>
      }
    >
      {props.children}
    </ProjectPageFrame>
  )
}
