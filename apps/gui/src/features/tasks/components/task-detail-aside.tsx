import type { ProjectId, Task } from "@agent-os/domain"
import { For, Match, Show, Switch } from "solid-js"
import { SpentAmountWithDetails } from "@/components/spent-amount.tsx"
import { ButtonLink } from "@/ui/button.tsx"
import { createTaskLiveLog } from "../stores/task-live-log.ts"
import {
  taskPositionText,
  taskStatusWords,
  taskWorkPlace,
  whyTaskIsWhereItIs,
} from "../utils/task-detail.ts"
import type { TaskRow } from "../utils/task-groups.ts"

const timeOfDay = (at: { readonly epochMilliseconds: number }) =>
  new Date(at.epochMilliseconds).toLocaleTimeString([], { hour12: false })

function TaskLiveLogBox(props: { project: ProjectId; row: TaskRow }) {
  const liveLog = createTaskLiveLog(
    props.project,
    props.row.task.id,
    props.row.task.attempts,
    () => props.row.task.status === "claimed" || props.row.task.status === "running",
  )
  return (
    <div class="flex flex-col gap-2">
      <h3 class="text-sm font-medium">Live log</h3>
      <div
        class="flex max-h-80 flex-col gap-1 overflow-y-auto rounded-lg bg-zinc-900 p-4 font-mono text-xs leading-4 text-zinc-200"
        role="log"
        aria-label="Live log"
      >
        <For each={liveLog.lines()}>
          {(line) => (
            <span class="break-words whitespace-pre-wrap">
              <span class="text-zinc-500">{timeOfDay(line.at)}</span> {line.text}
            </span>
          )}
        </For>
        <Switch>
          <Match when={liveLog.lines().length === 0 && props.row.task.attempts === 0}>
            <span class="text-zinc-500">No agent worked on this task yet.</span>
          </Match>
          <Match when={liveLog.liveLogState()._tag === "LogUnavailable"}>
            <span class="text-zinc-500">The log cannot be read now.</span>
          </Match>
        </Switch>
      </div>
    </div>
  )
}

/** The chosen task: what it is, why it waits or runs, when it is done, and its live log. */
export function TaskDetailAside(props: {
  project: ProjectId
  row: TaskRow
  requirementTasks: ReadonlyArray<Task>
}) {
  const task = () => props.row.task
  return (
    <aside
      aria-label="Task"
      class="flex w-90 shrink-0 flex-col gap-8 overflow-y-auto border-l border-line px-6 py-8"
    >
      <div class="flex flex-col gap-2">
        <span class="flex flex-wrap gap-x-3 text-xs text-zinc-500">
          <span>{taskPositionText(task(), props.requirementTasks)}</span>
          <Show when={taskWorkPlace(task())}>
            {(place) => <span class="font-mono">{place()}</span>}
          </Show>
        </span>
        <h2 class="text-2xl font-semibold tracking-tight">{task().spec.title}</h2>
        <span class="flex flex-wrap gap-x-3 text-sm text-zinc-600">
          <span>{taskStatusWords(props.row)}</span>
          <Show when={task().attempts > 1}>
            <span>Attempt {task().attempts}</span>
          </Show>
          <SpentAmountWithDetails on={{ task: task().id }} />
        </span>
      </div>
      <div class="flex flex-col gap-2">
        <h3 class="text-sm font-medium">Why it is here</h3>
        <p class="text-sm text-zinc-600">{whyTaskIsWhereItIs(props.row)}</p>
      </div>
      <Show when={task().spec.acceptanceCriteria.length > 0}>
        <div class="flex flex-col gap-2">
          <h3 class="text-sm font-medium">Done when</h3>
          <ul class="flex flex-col gap-2">
            <For each={task().spec.acceptanceCriteria}>
              {(criterion) => <li class="text-sm text-zinc-700">{criterion}</li>}
            </For>
          </ul>
        </div>
      </Show>
      <Show when={`${task().id}/${task().attempts}`} keyed>
        <TaskLiveLogBox project={props.project} row={props.row} />
      </Show>
      <Show when={task().pr}>
        {(pr) => (
          <ButtonLink href={pr().url} opensNewTab>
            Open PR #{pr().number}
          </ButtonLink>
        )}
      </Show>
    </aside>
  )
}
