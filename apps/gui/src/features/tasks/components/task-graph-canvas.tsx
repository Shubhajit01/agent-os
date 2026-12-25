import type { TaskId } from "@agent-os/domain"
import { For } from "solid-js"
import { taskStatusWords, taskWorkPlace } from "../utils/task-detail.ts"
import { layOutTaskGraph, TASK_CARD_HEIGHT, TASK_CARD_WIDTH } from "../utils/task-graph-layout.ts"
import { groupOfTask, type TaskGroupName, type TaskRow } from "../utils/task-groups.ts"

const STATUS_TEXT_CLASS: Record<TaskGroupName, string> = {
  WaitingForYou: "text-amber-700",
  Running: "text-orange-700",
  InReview: "text-blue-700",
  Planned: "text-zinc-500",
  Merged: "text-green-700",
}

function TaskCard(props: { row: TaskRow; x: number; y: number; chosen: boolean; href: string }) {
  const group = () => groupOfTask(props.row)
  return (
    <a
      href={props.href}
      aria-current={props.chosen ? "true" : "false"}
      class={`absolute flex items-center gap-3 rounded-xl bg-white pr-3 pl-4 shadow-md ${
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
        <span class="truncate text-xs text-zinc-500">
          <span class={`font-medium ${STATUS_TEXT_CLASS[group() ?? "Planned"]}`}>
            {taskStatusWords(props.row)}
          </span>
          {taskWorkPlace(props.row.task) === undefined ? "" : ` · ${taskWorkPlace(props.row.task)}`}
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
  const layout = () => layOutTaskGraph(props.rows)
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
