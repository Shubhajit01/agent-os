import {
  Field as UnstyledField,
  FieldError as UnstyledFieldError,
  FieldLabel as UnstyledFieldLabel,
} from "@ui-sdk/solid/field"
import type { ComponentProps } from "solid-js"
import { alertTextLook } from "./alert-text.tsx"
import { labelLook } from "./label.tsx"

/** One control with its label, its description and its error. */
export function Field(props: Omit<ComponentProps<typeof UnstyledField>, "class">) {
  return <UnstyledField {...props} class="flex flex-col gap-2" />
}

export function FieldLabel(props: Omit<ComponentProps<typeof UnstyledFieldLabel>, "class">) {
  return <UnstyledFieldLabel {...props} class={labelLook()} />
}

/** Shows while its `Field` is `invalid`. */
export function FieldError(props: Omit<ComponentProps<typeof UnstyledFieldError>, "class">) {
  return <UnstyledFieldError role="alert" {...props} class={alertTextLook({ tone: "error" })} />
}
