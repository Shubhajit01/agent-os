import { Input } from "@ui-sdk/solid/input"

/** The search of a list, as high as the buttons beside it. `label` also stands in the empty box. */
export function SearchBox(props: {
  label: string
  value: string
  onValueChange: (value: string) => void
}) {
  return (
    <Input
      type="search"
      aria-label={props.label}
      placeholder={props.label}
      value={props.value}
      onValueChange={(value) => props.onValueChange(value)}
      class="focus-ring h-8 w-64 min-w-0 rounded-lg border border-zinc-200 bg-white px-3 text-sm placeholder:text-zinc-400"
    />
  )
}
