import type { ProjectIcon } from "@agent-os/domain"
import { projectIconBodies } from "../../assets/icons/project-icons.ts"
import { type SolarIconName, solarIcons } from "../../assets/icons/solar-icons.ts"

function IconDrawing(props: { body: string; size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      innerHTML={props.body}
    />
  )
}

export function SolarIcon(props: { name: SolarIconName; size?: number }) {
  return <IconDrawing body={solarIcons[props.name]} size={props.size ?? 20} />
}

export function ProjectIconDrawing(props: { icon: ProjectIcon; size?: number }) {
  return <IconDrawing body={projectIconBodies[props.icon]} size={props.size ?? 16} />
}
