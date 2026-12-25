import { type ProjectAppearance, ProjectColor, ProjectIcon } from "@agent-os/domain"
import { For } from "solid-js"
import { ProjectIconDrawing } from "./icons/icon-drawings.tsx"
import { projectColorClass, projectColorSwatchClass } from "./icons/project-color-class.ts"

/**
 * The color swatches and the icon grid of a project's look, as real radio inputs. Used by "Add a
 * project" and by Settings. `name` keeps the radio groups of two pickers on one page apart.
 */
export function ProjectLookPicker(props: {
  name: string
  appearance: ProjectAppearance
  onChange: (appearance: ProjectAppearance) => void
}) {
  return (
    <div class="flex flex-col gap-8">
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-3 text-sm font-medium">Color</legend>
        <div class="flex flex-wrap gap-3">
          <For each={ProjectColor.literals}>
            {(color) => (
              <label
                class={`size-6 cursor-pointer rounded-full ring-offset-2 transition-transform hover:scale-110 has-checked:ring-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-4 ${projectColorSwatchClass[color]}`}
              >
                <input
                  type="radio"
                  name={`${props.name}-color`}
                  class="sr-only"
                  aria-label={color}
                  checked={props.appearance.color === color}
                  onChange={() => props.onChange({ ...props.appearance, color })}
                />
              </label>
            )}
          </For>
        </div>
      </fieldset>
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-3 text-sm font-medium">Icon</legend>
        <div class="grid grid-cols-8 gap-1">
          <For each={ProjectIcon.literals}>
            {(icon) => (
              <label
                class={`flex h-12 cursor-pointer items-center justify-center rounded-lg hover:bg-zinc-100 has-checked:bg-zinc-100 has-focus-visible:outline-2 ${
                  props.appearance.icon === icon
                    ? projectColorClass[props.appearance.color]
                    : "text-zinc-500"
                }`}
              >
                <input
                  type="radio"
                  name={`${props.name}-icon`}
                  class="sr-only"
                  aria-label={icon}
                  checked={props.appearance.icon === icon}
                  onChange={() => props.onChange({ ...props.appearance, icon })}
                />
                <ProjectIconDrawing icon={icon} size={24} />
              </label>
            )}
          </For>
        </div>
      </fieldset>
    </div>
  )
}
