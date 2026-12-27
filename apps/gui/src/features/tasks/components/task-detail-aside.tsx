import { taskNumberText } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { SpentAmountWithDetails } from "@/components/spent-amount.tsx"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { ButtonLink } from "@/ui/button.tsx"
import { taskStatusWords, taskWorkPlace, whyTaskIsWhereItIs } from "../utils/task-detail.ts"
import type { TaskRow } from "../utils/task-groups.ts"
import { AgentActivityLog } from "./agent-activity-log.tsx"

/** The chosen task: what it is, why it waits or runs, what its agent does, and when it is done. */
export function TaskDetailAside(props: { row: TaskRow }) {
  const task = () => props.row.task
  return (
    <aside
      aria-label="Task"
      class="flex w-110 shrink-0 flex-col gap-8 overflow-y-auto border-l border-line px-6 py-8"
    >
      <div class="flex flex-col gap-2">
        <span class="flex flex-wrap gap-x-3 text-xs text-zinc-500">
          <span class="font-medium text-zinc-700">{taskNumberText(task())}</span>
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
        <p class="text-sm text-zinc-600">
          <TextWithNumberLinks text={whyTaskIsWhereItIs(props.row)} links={props.row.numberLinks} />
        </p>
        <Show when={task().pr}>
          {(pr) => (
            <ButtonLink href={pr().url} opensNewTab>
              Open PR #{pr().number}
            </ButtonLink>
          )}
        </Show>
      </div>
      <Show when={task().attempts > 0 && `${task().id}/${task().attempts}`} keyed>
        <AgentActivityLog row={props.row} />
      </Show>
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
    </aside>
  )
}
