import { Label as UnstyledLabel } from "@ui-sdk/solid/label"
import type { ComponentProps } from "solid-js"

export const labelLook = "text-sm font-medium"

/** The visible name of a control outside a `Field`. */
export function Label(props: Omit<ComponentProps<typeof UnstyledLabel>, "class">) {
  return <UnstyledLabel {...props} class={labelLook} />
}
