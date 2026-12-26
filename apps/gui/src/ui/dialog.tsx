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
import { iconButtonLook } from "./button.tsx"
import { SolarIcon } from "./solar-icon.tsx"

const dialogLook = cva(
  "fixed m-auto rounded-2xl bg-white text-zinc-900 outline-none transition-[opacity,scale] duration-250 ease-out motion-reduce:duration-100 data-starting-style:opacity-0 data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:duration-150",
  {
    variants: {
      size: {
        default:
          "inset-0 flex h-fit max-h-[calc(100%-32px)] w-[min(520px,calc(100%-32px))] flex-col gap-8 overflow-y-auto p-8 shadow-2xl motion-safe:data-starting-style:scale-96 motion-safe:data-ending-style:scale-96",
        page: "inset-6 flex max-w-300 flex-col overflow-hidden border border-line shadow-xl motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98",
      },
    },
    defaultVariants: { size: "default" },
  },
)

/**
 * A task over the page. It shows while `open`; Escape, a press outside and the close button all run
 * `onClose`. Keep it rendered with `open` false, so that it can fade out: its children are made
 * anew each time it opens. Size `page` covers most of the page.
 */
export function Dialog(
  props: VariantProps<typeof dialogLook> & {
    open: boolean
    onClose: () => void
    /** `false` for a dialog with input that a press outside must not lose. */
    closeOnOutsidePress?: boolean
    /** The part that gets the focus when the dialog opens, as a CSS selector. Else the first control. */
    initialFocus?: string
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
      <DialogBackdrop class={backdropLook({ size: props.size })} />
      <DialogContent
        class={dialogLook({ size: props.size })}
        initialFocus={props.initialFocus ?? "auto"}
      >
        {props.children}
      </DialogContent>
    </UnstyledDialog>
  )
}

/**
 * The dimmed page behind a dialog. Behind a small dialog it is also a little blurred. A `page`
 * dialog covers almost all of the page, so its backdrop is not blurred: a blur there costs a lot
 * of drawing (the Logs dialog updates all the time) for a thin edge.
 */
const backdropLook = cva(
  "fixed inset-0 bg-zinc-900/25 transition-opacity duration-250 ease-out motion-reduce:duration-100 data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-150",
  {
    variants: { size: { default: "backdrop-blur-xs", page: "" } },
    defaultVariants: { size: "default" },
  },
)

const dialogTitleLook = cva("", {
  variants: {
    size: {
      default: "text-2xl font-semibold tracking-tight",
      small: "max-w-120 min-w-0 truncate text-sm font-medium",
    },
  },
  defaultVariants: { size: "default" },
})

/** Names the dialog, also for screen readers. Size `small` is for the top bar of a
 * `page` dialog: one line, at most 480 px wide, and a long title ends in "…".
 */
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

/** The top of a dialog: the title and the close button, closer to the content than other parts. */
export function DialogHeader(props: { title: string }) {
  return (
    <div class="-mb-3 flex items-start gap-4">
      <div class="flex grow flex-col gap-1">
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
