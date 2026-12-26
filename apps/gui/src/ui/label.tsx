import { Label as UnstyledLabel } from "@ui-sdk/solid/label"
import { cva, type VariantProps } from "class-variance-authority"
import { type ComponentProps, omit } from "solid-js"

export const labelLook = cva("font-medium", {
  variants: { size: { default: "text-sm", large: "text-base" } },
  defaultVariants: { size: "default" },
})

/** The visible name of a control outside a `Field`. */
export function Label(
  props: Omit<ComponentProps<typeof UnstyledLabel>, "class"> & VariantProps<typeof labelLook>,
) {
  return <UnstyledLabel {...omit(props, "size")} class={labelLook({ size: props.size })} />
}
