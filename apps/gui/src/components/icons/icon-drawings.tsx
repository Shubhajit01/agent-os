import type { ProjectIcon } from "@agent-os/domain"
import { projectIconBodies } from "@/assets/icons/project-icons.ts"
import { IconDrawing } from "@/ui/solar-icon.tsx"

export function ProjectIconDrawing(props: { icon: ProjectIcon; size?: number }) {
  return <IconDrawing body={projectIconBodies[props.icon]} size={props.size ?? 16} />
}
