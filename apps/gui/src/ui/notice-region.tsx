import type { JSX } from "@solidjs/web"
import {
  createToaster,
  ToastAction,
  ToastClose,
  ToastDescription,
  type Toaster,
  ToastRegion,
  ToastTitle,
  Toast as UnstyledToast,
} from "@ui-sdk/solid/toast"
import { buttonLook } from "./button.tsx"
import { SolarIcon } from "./solar-icon.tsx"
import { StatusDot } from "./status-dot.tsx"

/** Something that happened, or a change that was not saved, and the page where the user sees it. */
export interface Notice {
  readonly kind: "GoodNews" | "Problem"
  readonly title: string
  readonly description?: string | undefined
  readonly link?: { readonly label: string; readonly href: string }
}

export interface NoticeQueue {
  readonly toaster: Toaster<JSX.Element>
  /** Gives the id of the notice, for `close`. */
  readonly show: (notice: Notice) => string
  readonly close: (id: string) => void
  readonly closeAll: () => void
}

const GOOD_NEWS_DURATION_MS = 15_000

/** Good news goes away on its own; a problem stays until the user closes it or follows its link. */
export const createNoticeQueue = (): NoticeQueue => {
  const toaster = createToaster<JSX.Element>()
  return {
    toaster,
    show: ({ kind, title, description, link }) => {
      const show = kind === "Problem" ? toaster.error : toaster.success
      return show(title, {
        ...(description === undefined ? {} : { description }),
        ...(link === undefined ? {} : { action: link }),
        duration: kind === "Problem" ? Number.POSITIVE_INFINITY : GOOD_NEWS_DURATION_MS,
      })
    },
    close: (id) => toaster.dismiss(id),
    closeAll: () => toaster.dismiss(),
  }
}

/** The notices of `queue`, at the top center over every page and dialog, the newest first. There it covers
 * neither the close button of a dialog nor a message box. */
export function NoticeRegion(props: { queue: NoticeQueue }) {
  return (
    <ToastRegion
      toaster={props.queue.toaster}
      side="top"
      align="center"
      expanded
      class="top-4 bottom-auto w-90 max-w-[calc(100vw-48px)]"
    >
      {(item) => (
        <UnstyledToast class="arrival-motion mb-3 flex flex-col gap-3 rounded-xl border border-line bg-white p-4 shadow-lg data-ending-style:opacity-0">
          <div class="flex items-start gap-3">
            <span class="flex h-5 items-center">
              <StatusDot tone={item.type === "error" ? "amber" : "green"} />
            </span>
            <div class="flex min-w-0 grow flex-col gap-1">
              <ToastTitle class="text-sm font-medium wrap-anywhere" />
              <ToastDescription class="max-h-24 overflow-y-auto text-xs leading-snug wrap-anywhere text-zinc-500" />
            </div>
            <ToastClose
              aria-label="Close"
              class="focus-ring flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-500"
            >
              <SolarIcon name="close" size={16} />
            </ToastClose>
          </div>
          <ToastAction class={[buttonLook({ variant: "outline", size: "default" }), "self-end"]} />
        </UnstyledToast>
      )}
    </ToastRegion>
  )
}
