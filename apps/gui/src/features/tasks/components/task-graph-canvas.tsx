import { type RequirementId, type TaskId, taskNumberText } from "@agent-os/domain"
import { createMemo, For } from "solid-js"
import { TokensUsed } from "@/components/tokens-used.tsx"
import { NOT_PAINTED_FAR_FROM_SCREEN } from "@/ui/far-from-screen.ts"
import { createGraphView } from "../stores/graph-viewport.ts"
import { createTaskArrangement } from "../stores/task-arrangement.ts"
import { createTaskGraphPlacement } from "../stores/task-graph-placement.ts"
import { taskStatusWords, taskWorkPlace } from "../utils/task-detail.ts"
import { arrangedTaskGraph } from "../utils/task-graph-arrangement.ts"
import { TASK_CARD_HEIGHT, TASK_CARD_WIDTH } from "../utils/task-graph-layout.ts"
import { TASK_GROUP_LOOK } from "../utils/task-group-look.ts"
import { groupOfTask, type TaskRow } from "../utils/task-groups.ts"
import { GraphControls } from "./graph-controls.tsx"

function TaskCard(props: { row: TaskRow; x: number; y: number; chosen: boolean; href: string }) {
  const group = () => groupOfTask(props.row)
  return (
    <a
      href={props.href}
      data-task={props.row.task.id}
      draggable="false"
      aria-current={props.chosen ? "true" : "false"}
      class={`absolute flex items-center gap-3 rounded-xl bg-white pr-3 pl-4 shadow-md ${NOT_PAINTED_FAR_FROM_SCREEN} ${
        props.chosen ? "border-[1.5px] border-zinc-900" : "border border-zinc-900/5"
      }`}
      style={{
        left: `${props.x}px`,
        top: `${props.y}px`,
        width: `${TASK_CARD_WIDTH}px`,
        height: `${TASK_CARD_HEIGHT}px`,
      }}
    >
      <span class="flex min-w-0 grow flex-col">
        <span class="flex min-w-0 gap-x-3 text-xs text-zinc-500">
          <span class="shrink-0">{taskNumberText(props.row.task)}</span>
          <span class={`shrink-0 font-medium ${TASK_GROUP_LOOK[group() ?? "Planned"].textClass}`}>
            {taskStatusWords(props.row)}
          </span>
          <span class="grow truncate">{taskWorkPlace(props.row.task)}</span>
          <span class="shrink-0">
            <TokensUsed on={{ task: props.row.task.id }} />
          </span>
        </span>
        <span class="truncate text-base font-medium">{props.row.task.spec.title}</span>
      </span>
    </a>
  )
}

/** The size of one square of the dotted background, at actual size. */
const DOT_SPACING = 16

/**
 * The tasks of one requirement as cards, with a line from each needed task to the task that waits.
 * The user pans and zooms the graph and moves its cards.
 */
export function TaskGraphCanvas(props: {
  requirement: RequirementId
  rows: ReadonlyArray<TaskRow>
  chosenTask: TaskId | undefined
  hrefOfTask: (task: TaskId) => string
}) {
  const automaticLayout = createTaskGraphPlacement(() => props.rows)
  const arrangement = createTaskArrangement(props.requirement)
  const layout = createMemo(() => arrangedTaskGraph(automaticLayout(), arrangement.movedCards()))
  const view = createGraphView(layout, () => props.chosenTask, arrangement)
  const viewport = () => view.viewport() ?? { x: 0, y: 0, scale: 1 }
  return (
    <div class="relative flex min-w-0 grow">
      <section
        ref={view.holdCanvas}
        aria-label="Task graph"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard moves and zooms the graph from here
        tabindex="0"
        class="focus-ring relative min-w-0 grow cursor-grab touch-none overflow-clip bg-zinc-50 bg-[radial-gradient(#E2E3E8_1px,transparent_1px)] select-none data-dragging:cursor-grabbing data-dragging:**:cursor-grabbing"
        style={{
          "background-size": `${DOT_SPACING * viewport().scale}px ${DOT_SPACING * viewport().scale}px`,
          "background-position": `${viewport().x}px ${viewport().y}px`,
        }}
      >
        <div
          class={["absolute top-0 left-0 origin-top-left", { invisible: !view.viewport() }]}
          style={{
            transform: `translate(${viewport().x}px, ${viewport().y}px) scale(${viewport().scale})`,
          }}
        >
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
            <For each={layout().dependencyLines}>
              {(line) => (
                <>
                  <path d={line.path} class="stroke-zinc-300" />
                  <path d={line.arrowHead} class="stroke-zinc-400" />
                </>
              )}
            </For>
          </svg>
          <For each={layout().placedTasks} keyed={(placed) => placed.item.task.id}>
            {(placed) => (
              <TaskCard
                row={placed().item}
                x={placed().x}
                y={placed().y}
                chosen={props.chosenTask === placed().item.task.id}
                href={props.hrefOfTask(placed().item.task.id)}
              />
            )}
          </For>
        </div>
      </section>
      <GraphControls
        view={view}
        hasMovedCards={arrangement.movedCards().size > 0}
        resetLayout={arrangement.forgetArrangement}
      />
    </div>
  )
}
