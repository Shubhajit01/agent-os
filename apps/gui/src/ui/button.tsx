import type { JSX } from "@solidjs/web"
import {
  Button as UnstyledButton,
  type ButtonProps as UnstyledButtonProps,
} from "@ui-sdk/solid/button"
import { cva, type VariantProps } from "class-variance-authority"
import { omit } from "solid-js"
import { createDelayedPendingLook } from "./spin-delay.ts"

export const buttonLook = cva(
  "focus-ring press-feedback inline-flex shrink-0 items-center justify-center gap-2 text-sm whitespace-nowrap data-dimmed:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-zinc-900 font-medium text-white",
        outline: "border border-zinc-200 bg-white font-medium hover:bg-zinc-50",
        quiet: "text-zinc-600 hover:bg-zinc-100",
        danger: "text-red-700 hover:bg-red-50",
      },
      size: {
        default: "h-8 rounded-lg px-3",
        large: "h-10 rounded-xl px-4",
      },
    },
    defaultVariants: { variant: "outline", size: "default" },
  },
)

type ButtonLook = VariantProps<typeof buttonLook>

type ButtonProps = Omit<UnstyledButtonProps, "class"> &
  ButtonLook & {
    class?: string
    /**
     * Work that this button waits for is running: presses do nothing and it keeps the focus. It
     * looks dimmed only when the work takes a while (`createDelayedPendingLook`), so a quick answer
     * from the daemon shows no flicker.
     */
    busy?: boolean
  }

/** Runs an action. `class` is for its place in the layout, not for its look. */
export function Button(props: ButtonProps) {
  const showsBusy = createDelayedPendingLook(() => props.busy === true)
  const isDimmed = () => (props.disabled === true && props.busy !== true) || showsBusy()
  return (
    <UnstyledButton
      {...omit(props, "variant", "size", "class", "busy", "disabled")}
      disabled={props.disabled === true || props.busy === true}
      focusableWhenDisabled={props.busy === true || props.focusableWhenDisabled === true}
      aria-busy={props.busy === true ? "true" : undefined}
      data-dimmed={isDimmed() ? "" : undefined}
      class={[buttonLook({ variant: props.variant, size: props.size }), props.class]}
    />
  )
}

/** A link that looks like a button: it goes to another page. */
export function ButtonLink(
  props: ButtonLook & {
    href: string
    opensNewTab?: boolean
    class?: string
    children: JSX.Element
  },
) {
  return (
    <UnstyledButton
      class={[buttonLook({ variant: props.variant, size: props.size }), props.class]}
      render={(part) => (
        <a
          {...part}
          href={props.href}
          target={props.opensNewTab ? "_blank" : undefined}
          rel={props.opensNewTab ? "noreferrer" : undefined}
        />
      )}
    >
      {props.children}
    </UnstyledButton>
  )
}

const rowButtonLook = cva(
  "focus-ring flex w-full items-center gap-3 rounded-lg px-3 text-left data-disabled:cursor-default",
  {
    variants: {
      place: {
        list: "min-h-10 text-sm not-data-disabled:hover:bg-zinc-50",
        sidebar: "min-h-9 text-zinc-700 hover:bg-zinc-100 [&>svg]:text-zinc-500",
      },
    },
    defaultVariants: { place: "list" },
  },
)

/**
 * One row that the user presses to open something. A disabled row stays in its list, without the
 * hover. Place `sidebar` looks like the links of the sidebar.
 */
export function RowButton(
  props: Omit<UnstyledButtonProps, "class"> & VariantProps<typeof rowButtonLook>,
) {
  return <UnstyledButton {...omit(props, "place")} class={rowButtonLook({ place: props.place })} />
}

export const iconButtonLook = cva(
  "focus-ring press-feedback inline-flex shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-100 data-disabled:opacity-50",
  {
    variants: {
      size: {
        small: "size-6 rounded-md",
        default: "size-8 rounded-lg",
      },
    },
    defaultVariants: { size: "default" },
  },
)

type IconButtonProps = Omit<UnstyledButtonProps, "class" | "aria-label" | "title"> &
  VariantProps<typeof iconButtonLook> & {
    /** What the button does, for screen readers and as its hint on hover. */
    label: string
  }

/** A button that shows only an icon. */
export function IconButton(props: IconButtonProps) {
  return (
    <UnstyledButton
      {...omit(props, "size", "label")}
      aria-label={props.label}
      title={props.label}
      class={iconButtonLook({ size: props.size })}
    />
  )
}
