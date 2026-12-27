import type { ProjectId } from "@agent-os/domain"
import { type RouteSectionProps, useParams } from "@solidjs/router"
import { ProjectPageFrame } from "@/features/projects/components/project-page-frame.tsx"

/** A project's page, with its tabs. The open tab is a child route. */
export function ProjectPage(props: RouteSectionProps) {
  const params = useParams<{ project: string }>()
  return <ProjectPageFrame project={params.project as ProjectId}>{props.children}</ProjectPageFrame>
}
