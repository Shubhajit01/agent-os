import type { JSX } from "@solidjs/web"
import {
  DialogBackdrop,
  DialogClose,
  DialogContent,
  Dialog as UnstyledDialog,
  DialogDescription as UnstyledDialogDescription,
  DialogTitle as UnstyledDialogTitle,
} from "@ui-sdk/solid/dialog"
import { cva, type VariantProps } from "class-variance-authority"
import { Show } from "solid-js"
import { iconButtonLook } from "./button.tsx"
import { SolarIcon } from "./solar-icon.tsx"

const dialogLook = cva("fixed m-auto rounded-2xl bg-white text-zinc-900 outline-none", {
  variants: {
    size: {
      default:
        "inset-0 flex h-fit max-h-[calc(100%-32px)] w-[min(520px,calc(100%-32px))] flex-col gap-8 overflow-y-auto p-8 shadow-2xl",
      page: "inset-6 flex max-w-300 flex-col overflow-hidden border border-line shadow-xl",
    },
  },
  defaultVariants: { size: "default" },
})

/**
 * A task over the page. It shows while the caller renders it with `open`; Escape, a press outside
 * and the close button all run `onClose`. Size `page` covers most of the page.
 */
export function Dialog(
  props: VariantProps<typeof dialogLook> & {
    open: boolean
    onClose: () => void
    /** `false` for a dialog with input that a press outside must not lose. */
    closeOnOutsidePress?: boolean
    children: JSX.Element
  },
) {
  return (
    <UnstyledDialog
      open={props.open}
      closeOnOutsidePress={props.closeOnOutsidePress ?? true}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogBackdrop class="fixed inset-0 bg-zinc-900/25" />
      <DialogContent class={dialogLook({ size: props.size })}>{props.children}</DialogContent>
    </UnstyledDialog>
  )
}

const dialogTitleLook = cva("", {
  variants: {
    size: {
      default: "text-2xl font-semibold tracking-tight",
      small: "truncate text-sm font-medium",
    },
  },
  defaultVariants: { size: "default" },
})

/** Names the dialog, also for screen readers. Size `small` is for the top bar of a `page` dialog. */
export function DialogTitle(
  props: VariantProps<typeof dialogTitleLook> & { children: JSX.Element },
) {
  return (
    <UnstyledDialogTitle class={dialogTitleLook({ size: props.size })}>
      {props.children}
    </UnstyledDialogTitle>
  )
}

export function DialogDescription(props: { children: JSX.Element }) {
  return (
    <UnstyledDialogDescription class="text-sm text-zinc-600">
      {props.children}
    </UnstyledDialogDescription>
  )
}

export function DialogCloseButton() {
  return (
    <DialogClose aria-label="Close" class={iconButtonLook()}>
      <SolarIcon name="close" />
    </DialogClose>
  )
}

/** The top of a dialog: a small line, the title, and the close button. */
export function DialogHeader(props: { overline?: string; title: string }) {
  return (
    <div class="flex items-start gap-4">
      <div class="flex grow flex-col gap-1">
        <Show when={props.overline}>
          <span class="text-xs text-zinc-500">{props.overline}</span>
        </Show>
        <DialogTitle>{props.title}</DialogTitle>
      </div>
      <DialogCloseButton />
    </div>
  )
}

/** The bottom of a dialog: its buttons at the end of the line, the main one last. */
export function DialogActions(props: { children: JSX.Element }) {
  return <div class="flex items-center justify-end gap-2">{props.children}</div>
}
