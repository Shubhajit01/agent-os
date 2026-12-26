import { SwitchThumb, Switch as UnstyledSwitch } from "@ui-sdk/solid/switch"

/** Turns one setting on or off, at once. */
export function Switch(props: {
  /** The `for` of a visible `Label`. */
  id?: string
  label: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <UnstyledSwitch
      id={props.id}
      aria-label={props.label}
      checked={props.checked}
      onCheckedChange={(checked) => props.onCheckedChange(checked)}
      disabled={props.disabled ?? false}
      class="focus-ring inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full bg-zinc-200 p-0.5 transition-colors data-checked:bg-zinc-900 data-disabled:opacity-50"
    >
      <SwitchThumb class="size-4 rounded-full bg-white transition-transform duration-150 ease-out motion-reduce:transition-none data-checked:translate-x-4" />
    </UnstyledSwitch>
  )
}
