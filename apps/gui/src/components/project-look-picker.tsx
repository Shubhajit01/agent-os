import { type ProjectAppearance, ProjectColor, ProjectIcon } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { RadioGroup, RadioSwatch, RadioTile } from "@/ui/radio-group.tsx"
import { ProjectIconDrawing } from "./icons/icon-drawings.tsx"
import { projectColorSwatchClass } from "./icons/project-color-class.ts"
import { ProjectIcon as ProjectIconInItsColor } from "./icons/project-icon.tsx"

/** The color swatches and the icon grid of a project's look, in "Add a project" and Settings. */
export function ProjectLookPicker(props: {
  appearance: ProjectAppearance
  onChange: (appearance: ProjectAppearance) => void
}) {
  return (
    <div class="flex flex-col gap-8">
      <div class="flex flex-col gap-3">
        <span class="text-sm font-medium">Color</span>
        <RadioGroup
          label="Color"
          value={props.appearance.color}
          onValueChange={(color) => props.onChange({ ...props.appearance, color })}
          class="flex flex-wrap gap-3"
        >
          <For each={ProjectColor.literals}>
            {(color) => (
              <RadioSwatch
                value={color}
                label={color}
                colorClass={projectColorSwatchClass[color]}
              />
            )}
          </For>
        </RadioGroup>
      </div>
      <div class="flex flex-col gap-3">
        <span class="text-sm font-medium">Icon</span>
        <RadioGroup
          label="Icon"
          value={props.appearance.icon}
          onValueChange={(icon) => props.onChange({ ...props.appearance, icon })}
          class="grid grid-cols-8 gap-1"
        >
          <For each={ProjectIcon.literals}>
            {(icon) => (
              <RadioTile value={icon} label={icon}>
                <Show
                  when={props.appearance.icon === icon}
                  fallback={<ProjectIconDrawing icon={icon} size={24} />}
                >
                  <ProjectIconInItsColor appearance={props.appearance} size={24} />
                </Show>
              </RadioTile>
            )}
          </For>
        </RadioGroup>
      </div>
    </div>
  )
}
