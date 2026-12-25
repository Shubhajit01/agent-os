import type { ProjectAppearance } from "@agent-os/domain"
import { ProjectIconDrawing } from "./icon-drawings.tsx"
import { projectColorClass } from "./project-color-class.ts"

/** A project's line icon in its color; the default look until the user picks one. */
export function ProjectIcon(props: { appearance?: ProjectAppearance | undefined; size?: number }) {
  return (
    <span class={`inline-flex shrink-0 ${projectColorClass[props.appearance?.color ?? "orange"]}`}>
      <ProjectIconDrawing icon={props.appearance?.icon ?? "programming"} size={props.size ?? 16} />
    </span>
  )
}
