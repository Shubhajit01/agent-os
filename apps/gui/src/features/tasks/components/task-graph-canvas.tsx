import { type TaskId, taskNumberText } from "@agent-os/domain"
import { createEffect, For } from "solid-js"
import { SpentAmount } from "@/components/spent-amount.tsx"
import { createTaskGraphPlacement } from "../stores/task-graph-placement.ts"
import { taskStatusWords, taskWorkPlace } from "../utils/task-detail.ts"
import { TASK_CARD_HEIGHT, TASK_CARD_WIDTH } from "../utils/task-graph-layout.ts"
import { TASK_GROUP_LOOK } from "../utils/task-group-look.ts"
import { groupOfTask, type TaskRow } from "../utils/task-groups.ts"

function TaskCard(props: { row: TaskRow; x: number; y: number; chosen: boolean; href: string }) {
  const group = () => groupOfTask(props.row)
  let card: HTMLAnchorElement | undefined
  const scrollToTheChosenCard = (isChosen: boolean) => {
    if (isChosen) card?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }
  createEffect(() => props.chosen, scrollToTheChosenCard)
  return (
    <a
      ref={(element) => {
        card = element
      }}
      href={props.href}
      aria-current={props.chosen ? "true" : "false"}
      class={`absolute flex scroll-m-8 items-center gap-3 rounded-xl bg-white pr-3 pl-4 shadow-md ${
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
            <SpentAmount on={{ task: props.row.task.id }} />
          </span>
        </span>
        <span class="truncate text-base font-medium">{props.row.task.spec.title}</span>
      </span>
    </a>
  )
}

/** The tasks of one requirement as cards, with a line from each needed task to the task that waits. */
export function TaskGraphCanvas(props: {
  rows: ReadonlyArray<TaskRow>
  chosenTask: TaskId | undefined
  hrefOfTask: (task: TaskId) => string
}) {
  const layout = createTaskGraphPlacement(() => props.rows)
  return (
    <div class="relative min-w-0 grow overflow-auto bg-zinc-50 bg-[radial-gradient(#E2E3E8_1px,transparent_1px)] bg-size-[16px_16px] p-16">
      <div
        class="relative mx-auto"
        style={{ width: `${layout().width}px`, height: `${layout().height}px` }}
      >
        <svg
          aria-hidden="true"
          class="absolute inset-0"
          width={layout().width}
          height={layout().height}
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
    </div>
  )
}
