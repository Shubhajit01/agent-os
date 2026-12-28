import { taskNumberText } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { TokensUsed } from "@/components/tokens-used.tsx"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { createRowsShownInSteps } from "@/lib/rows-in-steps.ts"
import { taskGraphPath } from "@/lib/screen-paths.ts"
import { Board, BoardCard, BoardColumn } from "@/ui/board.tsx"
import { taskStatusWords } from "../utils/task-detail.ts"
import { TASK_GROUP_LOOK } from "../utils/task-group-look.ts"
import type { TaskGroup, TaskGroupName, TaskRow } from "../utils/task-groups.ts"
import { RetryTaskButton } from "./retry-task-button.tsx"
import { TaskRowNote } from "./task-row-note.tsx"

/**
 * A status that the column's name does not say already, such as "Failed" or "Starts again". A done
 * task has none: its note says whether its PR merged.
 */
function StatusBesideColumnName(props: { row: TaskRow; column: TaskGroupName }) {
  const look = () => TASK_GROUP_LOOK[props.column]
  const columnNameSaysIt = () =>
    props.column === "Done" || taskStatusWords(props.row) === look().statusWords
  return (
    <Show when={!columnNameSaysIt()}>
      <span class={`truncate font-medium ${look().textClass}`}>{taskStatusWords(props.row)}</span>
    </Show>
  )
}

function TaskBoardCard(props: { row: TaskRow; column: TaskGroupName }) {
  return (
    <BoardCard
      href={taskGraphPath(props.row.project.id, props.row.task.requirementId, props.row.task.id)}
      footer={
        <>
          <span class="text-xs text-zinc-600">
            <TextWithNumberLinks text={props.row.requirementNumber} links={props.row.numberLinks} />
          </span>
          <Show when={props.row.canBeRetried}>
            <RetryTaskButton row={props.row} variant="outline" />
          </Show>
        </>
      }
    >
      <span class="flex min-w-0 gap-x-2 text-xs text-zinc-500">
        <span class="shrink-0">{taskNumberText(props.row.task)}</span>
        <StatusBesideColumnName row={props.row} column={props.column} />
        <span class="ml-auto shrink-0 tabular-nums">
          <TokensUsed on={{ task: props.row.task.id }} />
        </span>
      </span>
      <span class="line-clamp-2 text-sm font-medium">{props.row.task.spec.title}</span>
      <span class="line-clamp-2 text-xs text-zinc-500">
        <TaskRowNote row={props.row} />
      </span>
    </BoardCard>
  )
}

function TaskBoardColumn(props: { group: TaskGroup }) {
  const shownRows = createRowsShownInSteps(() => props.group.rows)
  return (
    <BoardColumn
      name={TASK_GROUP_LOOK[props.group.name].label}
      tone={TASK_GROUP_LOOK[props.group.name].dotTone}
      count={props.group.rows.length}
    >
      <For each={shownRows()} keyed={(row) => row.task.id}>
        {(row) => <TaskBoardCard row={row()} column={props.group.name} />}
      </For>
    </BoardColumn>
  )
}

/** The tasks on a board, with a column for each group. A card moves on its own when its task does. */
export function TaskBoard(props: { groups: ReadonlyArray<TaskGroup> }) {
  return (
    <Board label="Tasks by status">
      <For each={props.groups} keyed={(group) => group.name}>
        {(group) => <TaskBoardColumn group={group()} />}
      </For>
    </Board>
  )
}
