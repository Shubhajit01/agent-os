import { type RequirementId, type TaskId, taskNumberText } from "@agent-os/domain"
import { createMemo, For } from "solid-js"
import { TokensUsed } from "@/components/tokens-used.tsx"
import { NOT_PAINTED_FAR_FROM_SCREEN } from "@/ui/far-from-screen.ts"
import { StatusDot } from "@/ui/status-dot.tsx"
import { createGraphView } from "../stores/graph-viewport.ts"
import { createPointedTask } from "../stores/pointed-task.ts"
import { createTaskArrangement } from "../stores/task-arrangement.ts"
import { createTaskGraphPlacement } from "../stores/task-graph-placement.ts"
import { taskStatusWords, taskWorkPlace } from "../utils/task-detail.ts"
import { arrangedTaskGraph } from "../utils/task-graph-arrangement.ts"
import { taskAndItsNeighbors } from "../utils/task-graph-highlight.ts"
import { TASK_CARD_HEIGHT, TASK_CARD_WIDTH } from "../utils/task-graph-layout.ts"
import { TASK_GROUP_LOOK } from "../utils/task-group-look.ts"
import { groupOfTask, type TaskGroupName, type TaskRow } from "../utils/task-groups.ts"
import { GraphControls } from "./graph-controls.tsx"
import { TaskGraphLineStarts, TaskGraphLines } from "./task-graph-lines.tsx"

/** A card's border says that an agent works on the task, or that the task waits for the user. */
const CARD_BORDER: Partial<Record<TaskGroupName, string>> = {
  Running: "border border-green-400",
  WaitingForYou: "border border-amber-400",
}

function TaskCard(props: {
  row: TaskRow
  x: number
  y: number
  chosen: boolean
  faded: boolean
  href: string
  hover: (task: TaskId | undefined) => void
  focus: (task: TaskId | undefined) => void
}) {
  const group = () => groupOfTask(props.row)
  const look = () => TASK_GROUP_LOOK[group() ?? "Planned"]
  const border = () =>
    props.chosen
      ? "border-[1.5px] border-zinc-900"
      : (CARD_BORDER[group() ?? "Planned"] ?? "border border-zinc-900/5")
  return (
    <a
      href={props.href}
      data-task={props.row.task.id}
      draggable="false"
      aria-current={props.chosen ? "true" : "false"}
      onPointerEnter={(event) => {
        // A finger does not hover: it gets no later event that could end the highlight.
        if (event.pointerType !== "touch") props.hover(props.row.task.id)
      }}
      onPointerLeave={(event) => {
        // A drag gives the pointer to the canvas: the dragged card stays the hovered one.
        if (!event.currentTarget.closest("[data-dragging]")) props.hover(undefined)
      }}
      onFocus={(event) => {
        // A press with the mouse focuses the card too; only the keyboard points with focus.
        if (event.currentTarget.matches(":focus-visible")) props.focus(props.row.task.id)
      }}
      onBlur={() => props.focus(undefined)}
      class={[
        "absolute flex items-center gap-3 rounded-2xl bg-white pr-3 pl-4 shadow-md hover:shadow-xl",
        NOT_PAINTED_FAR_FROM_SCREEN,
        border(),
        { "opacity-40": props.faded },
      ]}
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
          <span class="flex shrink-0 items-center gap-1.5">
            <StatusDot tone={look().dotTone} />
            <span class={`font-medium ${look().textClass}`}>{taskStatusWords(props.row)}</span>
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
  const pointed = createPointedTask()
  const placedById = createMemo(
    () => new Map(layout().placedTasks.map((placed) => [placed.item.task.id, placed])),
  )
  const groupOfTaskOnGraph = (task: TaskId) => {
    const placed = placedById().get(task)
    return placed && groupOfTask(placed.item)
  }
  const neighborsOfPointedTask = createMemo(() => {
    const task = pointed.pointedTask()
    if (task === undefined || !placedById().has(task)) return undefined
    return taskAndItsNeighbors(task, layout().dependencyLines)
  })
  const isFaded = (task: TaskId) => neighborsOfPointedTask()?.has(task) === false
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
          <TaskGraphLines
            lines={layout().dependencyLines}
            pointedTask={pointed.pointedTask()}
            groupOfTask={groupOfTaskOnGraph}
          />
          <For each={layout().placedTasks} keyed={(placed) => placed.item.task.id}>
            {(placed) => (
              <TaskCard
                row={placed().item}
                x={placed().x}
                y={placed().y}
                chosen={props.chosenTask === placed().item.task.id}
                faded={isFaded(placed().item.task.id)}
                href={props.hrefOfTask(placed().item.task.id)}
                hover={pointed.hover}
                focus={pointed.focus}
              />
            )}
          </For>
          <TaskGraphLineStarts
            lines={layout().dependencyLines}
            pointedTask={pointed.pointedTask()}
            groupOfTask={groupOfTaskOnGraph}
            placeOfTask={(task) => placedById().get(task)}
          />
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
