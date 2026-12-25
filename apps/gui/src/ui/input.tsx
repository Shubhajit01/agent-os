import { Input as UnstyledInput, InputGroup as UnstyledInputGroup } from "@ui-sdk/solid/input"
import type { ComponentProps } from "solid-js"

/** One line of text. Alone it has its own border; in an `InputGroup` the group has it. */
export function Input(props: Omit<ComponentProps<typeof UnstyledInput>, "class">) {
  return (
    <UnstyledInput
      {...props}
      class="h-12 min-w-0 rounded-2xl border border-zinc-200 bg-transparent px-4 text-base outline-none focus:border-zinc-400 data-disabled:opacity-50 in-data-[slot=input-group]:h-11 in-data-[slot=input-group]:grow in-data-[slot=input-group]:border-0 in-data-[slot=input-group]:px-0 in-data-[slot=input-group]:text-sm"
    />
  )
}

/** An `Input` with an icon or a note beside it, in one border. */
export function InputGroup(props: Omit<ComponentProps<typeof UnstyledInputGroup>, "class">) {
  return (
    <UnstyledInputGroup
      {...props}
      class="flex min-h-12 items-center gap-3 rounded-2xl border border-zinc-200 px-4 focus-within:border-zinc-400"
    />
  )
}
