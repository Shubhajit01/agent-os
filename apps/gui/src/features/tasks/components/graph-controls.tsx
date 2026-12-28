import { Show } from "solid-js"
import { Button, IconButton } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { KEY_ZOOM_FACTOR } from "../stores/graph-gestures.ts"
import type { GraphView } from "../stores/graph-viewport.ts"

/** The buttons in the corner of the graph: zoom, fit, and back to the automatic layout. */
export function GraphControls(props: {
  view: GraphView
  hasMovedCards: boolean
  resetLayout: () => void
}) {
  return (
    <div class="absolute bottom-4 left-4 flex items-center gap-1 rounded-xl border border-zinc-900/5 bg-white p-1 shadow-md">
      <IconButton label="Zoom out" onClick={() => props.view.zoomFromMiddle(1 / KEY_ZOOM_FACTOR)}>
        <SolarIcon name="minus" size={18} />
      </IconButton>
      <Button
        variant="quiet"
        title="Show at actual size"
        onClick={() => props.view.showActualSize()}
      >
        <span class="min-w-10 tabular-nums">
          {Math.round((props.view.viewport()?.scale ?? 1) * 100)}%
        </span>
      </Button>
      <IconButton label="Zoom in" onClick={() => props.view.zoomFromMiddle(KEY_ZOOM_FACTOR)}>
        <SolarIcon name="plus" size={18} />
      </IconButton>
      <IconButton label="Fit to screen" onClick={() => props.view.fit()}>
        <SolarIcon name="maximize" size={18} />
      </IconButton>
      <Show when={props.hasMovedCards}>
        <Button variant="quiet" onClick={() => props.resetLayout()}>
          Reset layout
        </Button>
      </Show>
    </div>
  )
}
