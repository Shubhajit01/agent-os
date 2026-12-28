import { Input as UnstyledInput, InputGroup as UnstyledInputGroup } from "@ui-sdk/solid/input"
import { cva, type VariantProps } from "class-variance-authority"
import { type ComponentProps, omit } from "solid-js"

const inputLook = cva(
  "min-w-0 border border-zinc-200 outline-none focus:border-zinc-400 data-disabled:opacity-50",
  {
    variants: {
      variant: {
        field:
          "h-12 rounded-2xl bg-transparent px-4 text-base in-data-[slot=input-group]:h-11 in-data-[slot=input-group]:grow in-data-[slot=input-group]:border-0 in-data-[slot=input-group]:px-0 in-data-[slot=input-group]:text-sm",
        search: "focus-ring h-8 w-64 rounded-lg bg-white px-3 text-sm placeholder:text-zinc-400",
      },
    },
    defaultVariants: { variant: "field" },
  },
)

/**
 * One line of text. Alone it has its own border; in an `InputGroup` the group has it. The `search`
 * variant is as high as the buttons beside it, for the search of a list.
 */
export function Input(
  props: Omit<ComponentProps<typeof UnstyledInput>, "class"> & VariantProps<typeof inputLook>,
) {
  return <UnstyledInput {...omit(props, "variant")} class={inputLook({ variant: props.variant })} />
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
