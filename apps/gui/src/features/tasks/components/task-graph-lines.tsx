import type { TaskId } from "@agent-os/domain"
import { For } from "solid-js"
import {
  type LineProgress,
  lineTouches,
  progressOfNeededWork,
} from "../utils/task-graph-highlight.ts"
import {
  type DependencyLine,
  TASK_CARD_HEIGHT,
  TASK_CARD_WIDTH,
} from "../utils/task-graph-layout.ts"
import type { TaskGroupName } from "../utils/task-groups.ts"

const LINE_LOOK: Record<LineProgress, { line: string; mark: string }> = {
  NeededWorkIsDone: { line: "stroke-violet-300", mark: "stroke-violet-500 fill-violet-500" },
  NeededWorkIsUnderWay: { line: "stroke-green-400", mark: "stroke-green-600 fill-green-600" },
  NeededWorkIsNotStarted: {
    line: "stroke-zinc-300 [stroke-dasharray:4_4]",
    mark: "stroke-zinc-400 fill-zinc-400",
  },
}

const POINTED_LINE_LOOK = { line: "stroke-zinc-900", mark: "stroke-zinc-900 fill-zinc-900" }

interface LinesProps {
  lines: ReadonlyArray<DependencyLine>
  pointedTask: TaskId | undefined
  groupOfTask: (task: TaskId) => TaskGroupName | undefined
}

const lookOfLine = (line: DependencyLine, props: LinesProps) =>
  props.pointedTask !== undefined && lineTouches(line, props.pointedTask)
    ? POINTED_LINE_LOOK
    : LINE_LOOK[progressOfNeededWork(props.groupOfTask(line.neededTask))]

const isFaded = (line: DependencyLine, pointedTask: TaskId | undefined) =>
  pointedTask !== undefined && !lineTouches(line, pointedTask)

/** The lines and their arrow heads, under the cards. */
export function TaskGraphLines(props: LinesProps) {
  return (
    <svg
      aria-hidden="true"
      class="absolute top-0 left-0 overflow-visible"
      width="1"
      height="1"
      fill="none"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <For each={props.lines}>
        {(line) => (
          <g class={{ "opacity-30": isFaded(line, props.pointedTask) }}>
            <path d={line.path} class={lookOfLine(line, props).line} />
            <path d={line.arrowHead} class={[lookOfLine(line, props).mark, "fill-none!"]} />
          </g>
        )}
      </For>
    </svg>
  )
}

/** A dot where the lines leave a card, over the card's edge. */
export function TaskGraphLineStarts(
  props: LinesProps & {
    placeOfTask: (task: TaskId) => { readonly x: number; readonly y: number } | undefined
  },
) {
  return (
    <svg
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0 overflow-visible"
      width="1"
      height="1"
    >
      <For each={props.lines}>
        {(line) => (
          <circle
            cx={(props.placeOfTask(line.neededTask)?.x ?? 0) + TASK_CARD_WIDTH / 2}
            cy={(props.placeOfTask(line.neededTask)?.y ?? 0) + TASK_CARD_HEIGHT}
            r="3.5"
            class={[
              lookOfLine(line, props).mark,
              { "opacity-30": isFaded(line, props.pointedTask) },
            ]}
          />
        )}
      </For>
    </svg>
  )
}
