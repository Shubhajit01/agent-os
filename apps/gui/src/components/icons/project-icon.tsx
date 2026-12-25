import type { ProjectAppearance } from "@agent-os/domain"
import { ProjectIconDrawing } from "./icon-drawings.tsx"
import { projectColorClass } from "./project-color-class.ts"

/** How a project looks until the user picks an icon and a color. */
export const DEFAULT_PROJECT_APPEARANCE: ProjectAppearance = {
  icon: "programming",
  color: "orange",
}

/** A project's line icon in its color; the default look until the user picks one. */
export function ProjectIcon(props: { appearance?: ProjectAppearance | undefined; size?: number }) {
  const appearance = () => props.appearance ?? DEFAULT_PROJECT_APPEARANCE
  return (
    <span class={`inline-flex shrink-0 ${projectColorClass[appearance().color]}`}>
      <ProjectIconDrawing icon={appearance().icon} size={props.size ?? 16} />
    </span>
  )
}
