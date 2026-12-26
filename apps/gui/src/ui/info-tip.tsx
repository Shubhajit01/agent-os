import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip"
import { SolarIcon } from "./solar-icon.tsx"

/**
 * A small "i" that shows a secondary explanation on hover or focus. The page keeps only what the
 * user needs to act; the rest goes here. `label` names what the tip explains, for screen readers.
 */
export function InfoTip(props: { label: string; text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={`About ${props.label}`}
        class="focus-ring inline-flex size-5 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-zinc-600"
      >
        <SolarIcon name="info" size={16} />
      </TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={6}
        class="popup-motion z-50 max-w-72 rounded-lg bg-zinc-900 px-3 py-2 text-xs leading-5 font-normal whitespace-normal text-white shadow-lg"
      >
        {props.text}
      </TooltipContent>
    </Tooltip>
  )
}
