import type { JSX } from "@solidjs/web"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip"
import { createUniqueId, Show } from "solid-js"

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
        class="focus-ring cursor-default rounded-sm underline decoration-zinc-300 decoration-dotted underline-offset-4"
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
      <TooltipContent
        side="top"
        sideOffset={6}
        class="popup-motion z-50 w-72 rounded-lg bg-zinc-900 px-3 py-2.5 text-left text-xs leading-5 font-normal whitespace-normal text-white shadow-lg"
      >
        {(state) => <Show when={state.open}>{props.details}</Show>}
      </TooltipContent>
    </Tooltip>
  )
}
