import type { JSX } from "@solidjs/web"
import { Label as UnstyledLabel } from "@ui-sdk/solid/label"
import { Radio as UnstyledRadio, RadioGroup as UnstyledRadioGroup } from "@ui-sdk/solid/radio"
import { cva, type VariantProps } from "class-variance-authority"
import { Show } from "solid-js"
import { InfoTip } from "./info-tip.tsx"

/** One choice of a few, all visible. Its options: `RadioOption`, `RadioSwatch` or `RadioTile`. */
export function RadioGroup<Value extends string>(props: {
  label: string
  value: Value
  onValueChange: (value: Value) => void
  disabled?: boolean
  class?: string
  children: JSX.Element
}) {
  return (
    <UnstyledRadioGroup<Value>
      aria-label={props.label}
      value={props.value}
      onValueChange={(value) => {
        if (value !== null) props.onValueChange(value)
      }}
      disabled={props.disabled ?? false}
      class={props.class}
    >
      {props.children}
    </UnstyledRadioGroup>
  )
}

const optionLook = cva("flex items-start", {
  variants: {
    size: {
      default: "gap-3 py-3",
      large: "gap-4 border-t border-zinc-100 py-4",
    },
  },
  defaultVariants: { size: "default" },
})

const optionTitleLook = cva("flex items-center gap-2 font-medium", {
  variants: { size: { default: "text-sm", large: "text-base" } },
  defaultVariants: { size: "default" },
})

/**
 * An option with one label. `description` says what it means when the user needs that to choose;
 * `info` puts a secondary explanation in an `InfoTip`.
 */
export function RadioOption(
  props: VariantProps<typeof optionLook> & {
    value: string
    title: string
    /** A short word after the title, such as "default". */
    note?: string | undefined
    description?: string | undefined
    info?: string | undefined
  },
) {
  return (
    <div class={optionLook({ size: props.size })}>
      <UnstyledLabel class="flex cursor-pointer items-start gap-3">
        <UnstyledRadio
          value={props.value}
          class="focus-ring mt-0.5 size-4 shrink-0 rounded-full border-[1.5px] border-zinc-300 data-checked:border-[5px] data-checked:border-zinc-900"
        />
        <span class="flex flex-col gap-0.5">
          <span class={optionTitleLook({ size: props.size })}>
            {props.title}
            <Show when={props.note}>
              <span class="text-xs font-normal text-zinc-500">{props.note}</span>
            </Show>
          </span>
          <Show when={props.description}>
            <span class="text-sm text-zinc-600">{props.description}</span>
          </Show>
        </span>
      </UnstyledLabel>
      <Show when={props.info}>
        {(info) => (
          <span class="ml-1 flex h-5 items-center">
            <InfoTip label={props.title} text={info()} />
          </span>
        )}
      </Show>
    </div>
  )
}

/** A round color to pick. `colorClass` gives its background and the color of its ring. */
export function RadioSwatch(props: { value: string; label: string; colorClass: string }) {
  return (
    <UnstyledRadio
      value={props.value}
      aria-label={props.label}
      class={[
        "size-6 cursor-pointer rounded-full ring-offset-2 transition-transform duration-150 ease-out motion-safe:hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-4 data-checked:ring-2",
        props.colorClass,
      ]}
    />
  )
}

/** A picture to pick, such as an icon. */
export function RadioTile(props: {
  value: string
  label: string
  class?: string
  children: JSX.Element
}) {
  return (
    <UnstyledRadio
      value={props.value}
      aria-label={props.label}
      class={[
        "focus-ring flex h-12 cursor-pointer items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 data-checked:bg-zinc-100",
        props.class,
      ]}
    >
      {props.children}
    </UnstyledRadio>
  )
}
