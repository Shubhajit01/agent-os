import { type TaskId, taskNumberText } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { InlineMarkdown } from "@/components/markdown.tsx"
import { TokensUsedWithDetails } from "@/components/tokens-used.tsx"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { ButtonLink, IconButton } from "@/ui/button.tsx"
import { CollapsibleCard } from "@/ui/collapsible-group.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { StatusPill } from "@/ui/status-pill.tsx"
import { createTaskDetailFolding, type TaskDetailCard } from "../stores/task-detail-folding.ts"
import {
  taskPositionText,
  taskStatusTone,
  taskStatusWords,
  taskWorkPlace,
  whatToDoAboutFailedTask,
  whyTaskIsWhereItIs,
} from "../utils/task-detail.ts"
import type { TaskRow } from "../utils/task-groups.ts"
import { neighborsOfTask } from "../utils/task-order.ts"
import { AgentActivityLog } from "./agent-activity-log.tsx"
import { ModelAndEffortInUse } from "./model-and-effort-in-use.tsx"
import { RetryTaskButton } from "./retry-task-button.tsx"

/** Opens the task before or after the shown one. */
function PreviousAndNextTask(props: {
  task: TaskId
  requirementRows: ReadonlyArray<TaskRow>
  openTask: (task: TaskId) => void
}) {
  const neighbors = () => neighborsOfTask(props.task, props.requirementRows)
  const open = (task: TaskId | undefined) => {
    if (task !== undefined) props.openTask(task)
  }
  return (
    <span class="flex shrink-0 gap-1">
      <IconButton
        label="Previous task"
        disabled={neighbors().previous === undefined}
        focusableWhenDisabled
        onClick={() => open(neighbors().previous)}
      >
        <SolarIcon name="chevron-left" size={18} />
      </IconButton>
      <IconButton
        label="Next task"
        disabled={neighbors().next === undefined}
        focusableWhenDisabled
        onClick={() => open(neighbors().next)}
      >
        <SolarIcon name="chevron-right" size={18} />
      </IconButton>
    </span>
  )
}

/**
 * The chosen task: what it is, then a card each for why it waits or runs, what its agent does, and when
 * it is done. `requirementRows` is in the order that "Previous task" and "Next task" follow.
 */
export function TaskDetailAside(props: {
  row: TaskRow
  requirementRows: ReadonlyArray<TaskRow>
  openTask: (task: TaskId) => void
}) {
  const task = () => props.row.task
  const requirementTasks = () => props.requirementRows.map((row) => row.task)
  const folding = createTaskDetailFolding()
  const foldingOf = (card: TaskDetailCard) => ({
    open: !folding.isFolded(card),
    onOpenChange: () => folding.toggleFolding(card),
  })
  return (
    <aside
      aria-label="Task"
      class="flex w-110 shrink-0 flex-col gap-3 overflow-y-auto border-l border-line px-4 pt-4 pb-8"
    >
      <div class="flex flex-col gap-2 px-2 pb-3">
        <div class="flex items-center gap-3 text-xs text-zinc-500">
          <span class="shrink-0 font-medium text-zinc-700">{taskNumberText(task())}</span>
          <span class="min-w-0 grow truncate font-mono">{taskWorkPlace(task())}</span>
          <span class="shrink-0">{taskPositionText(task(), requirementTasks())}</span>
          <PreviousAndNextTask
            task={task().id}
            requirementRows={props.requirementRows}
            openTask={props.openTask}
          />
        </div>
        <h2 class="text-2xl font-semibold tracking-tight">{task().spec.title}</h2>
        <div class="flex flex-wrap items-center gap-2 text-sm text-zinc-600">
          <StatusPill tone={taskStatusTone(props.row)}>{taskStatusWords(props.row)}</StatusPill>
          <Show when={task().attempts > 1}>
            <StatusPill tone="gray">Attempt {task().attempts}</StatusPill>
          </Show>
          <ModelAndEffortInUse task={task().id} attempt={task().attempts} />
          <TokensUsedWithDetails on={{ task: task().id }} />
        </div>
      </div>
      <CollapsibleCard title="Why it is here" {...foldingOf("WhyItIsHere")}>
        <div class="flex flex-col items-start gap-3">
          <p class="wrap-anywhere text-zinc-600">
            <TextWithNumberLinks
              text={whyTaskIsWhereItIs(props.row)}
              links={props.row.numberLinks}
            />
          </p>
          <Show when={task().status === "failed"}>
            <p class="wrap-anywhere text-zinc-600">
              <TextWithNumberLinks
                text={whatToDoAboutFailedTask(props.row)}
                links={props.row.numberLinks}
              />
            </p>
          </Show>
          <div class="flex flex-wrap items-start gap-2 empty:hidden">
            <Show when={props.row.canBeRetried && task().id} keyed>
              <RetryTaskButton row={props.row} variant="primary" />
            </Show>
            <Show when={task().pr}>
              {(pr) => (
                <ButtonLink href={pr().url} opensNewTab>
                  Open PR #{pr().number}
                </ButtonLink>
              )}
            </Show>
          </div>
        </div>
      </CollapsibleCard>
      <Show when={task().attempts > 0 && `${task().id}/${task().attempts}`} keyed>
        <AgentActivityLog row={props.row} {...foldingOf("AgentActivity")} />
      </Show>
      <Show when={task().spec.acceptanceCriteria.length > 0}>
        <CollapsibleCard title="Done when" {...foldingOf("DoneWhen")}>
          <ul class="flex flex-col divide-y divide-zinc-100">
            <For each={task().spec.acceptanceCriteria}>
              {(criterion) => (
                <li class="py-2 wrap-anywhere text-zinc-700 first:pt-0 last:pb-0">
                  <InlineMarkdown text={criterion} />
                </li>
              )}
            </For>
          </ul>
        </CollapsibleCard>
      </Show>
    </aside>
  )
}
