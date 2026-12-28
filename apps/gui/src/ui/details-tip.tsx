import type { JSX } from "@solidjs/web"
import {
  createTooltipController,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip"
import { createUniqueId, onCleanup, Show } from "solid-js"

const TIP_TEXT_LOOK =
  "focus-ring cursor-default rounded-sm underline decoration-zinc-300 decoration-dotted underline-offset-4"

const TIP_BUBBLE_LOOK =
  "popup-motion z-50 w-72 rounded-lg bg-zinc-900 px-3 py-2.5 text-left text-xs leading-5 font-normal whitespace-normal text-white shadow-lg"

const rowTip = createTooltipController<() => JSX.Element>()

/**
 * Text that shows more about itself on hover, such as what an amount is made of. The details are
 * on the page only while they show. Inside a link or a row that opens on a press, the text is not a
 * stop of its own for the keyboard; elsewhere, `isFocusable` lets keyboard focus open it too.
 */
export function DetailsTip(props: {
  children: JSX.Element
  details: JSX.Element
  isFocusable?: boolean
}) {
  // A trigger needs a name. A button is named by its text but cannot go inside a link, so the text
  // is a note that names itself.
  const id = `details-tip-${createUniqueId()}`
  return (
    <Tooltip>
      <TooltipTrigger
        class={TIP_TEXT_LOOK}
        render={(part) => (
          <span
            {...part}
            id={id}
            role="note"
            aria-labelledby={id}
            tabindex={props.isFocusable ? 0 : undefined}
          />
        )}
      >
        {props.children}
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} class={TIP_BUBBLE_LOOK}>
        {(state) => <Show when={state.open}>{props.details}</Show>}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * A `DetailsTip` for text in the rows and cards of a long list: all of them show their details in one
 * `RowDetailsTipBubble`, which must be on the page. A tooltip for each row made a list open slowly.
 */
export function RowDetailsTip(props: { children: JSX.Element; details: () => JSX.Element }) {
  const id = `row-details-tip-${createUniqueId()}`
  const showDetails = () => props.details()
  // The shared tooltip stays when this text leaves the page, so it closes an open tip of its own.
  onCleanup(() =>
    queueMicrotask(() => {
      if (rowTip.getPayload() === showDetails) rowTip.close()
    }),
  )
  return (
    <TooltipTrigger
      controller={rowTip}
      payload={showDetails}
      class={TIP_TEXT_LOOK}
      render={(part) => <span {...part} id={id} role="note" aria-labelledby={id} />}
    >
      {props.children}
    </TooltipTrigger>
  )
}

export function RowDetailsTipBubble() {
  return (
    <Tooltip controller={rowTip}>
      <TooltipContent<() => JSX.Element> side="top" sideOffset={6} class={TIP_BUBBLE_LOOK}>
        {(state) => <Show when={state.open}>{state.payload?.()}</Show>}
      </TooltipContent>
    </Tooltip>
  )
}
