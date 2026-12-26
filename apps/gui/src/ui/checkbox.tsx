import { CheckboxIndicator, Checkbox as UnstyledCheckbox } from "@ui-sdk/solid/checkbox"
import { SolarIcon } from "./solar-icon.tsx"

/** Takes one item of a list, or leaves it out. Nothing happens before the user presses a button. */
export function Checkbox(props: {
  /** The `for` of a visible `Label`. */
  id: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <UnstyledCheckbox
      id={props.id}
      checked={props.checked}
      onCheckedChange={(checked) => props.onCheckedChange(checked === true)}
      disabled={props.disabled ?? false}
      class="focus-ring inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md border-[1.5px] border-zinc-300 text-white data-checked:border-zinc-900 data-checked:bg-zinc-900 data-disabled:cursor-default data-disabled:opacity-50"
    >
      <CheckboxIndicator>
        <SolarIcon name="check" size={16} />
      </CheckboxIndicator>
    </UnstyledCheckbox>
  )
}
