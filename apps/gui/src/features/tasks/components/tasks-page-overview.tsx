import { For, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { ProjectTabs } from "@/components/project-tabs.tsx"
import { createGroupFolding } from "@/lib/group-folding.ts"
import { createProjectChoiceTabs } from "@/lib/project-choice.ts"
import { createTaskOverview } from "../api/task-overview.ts"
import { createSchedulerPausing, type SchedulerPausing } from "../stores/scheduler-pausing.ts"
import {
  everySchedulerIsPaused,
  groupTasks,
  type ProjectScheduler,
  pausedProjectNotes,
  type TaskGroup,
  type TaskGroupName,
  type TaskRow,
  taskNote,
  workingAgentsText,
} from "../utils/task-groups.ts"
import { taskGraphPath } from "../utils/task-paths.ts"

const GROUP_LABEL: Record<TaskGroupName, string> = {
  WaitingForYou: "WAITING FOR YOU",
  Running: "RUNNING",
  InReview: "IN REVIEW",
  Planned: "PLANNED",
  Merged: "MERGED",
}

const GROUP_PILL_CLASS: Record<TaskGroupName, string> = {
  WaitingForYou: "bg-orange-50 text-orange-700",
  Running: "bg-green-50 text-green-700",
  InReview: "bg-blue-50 text-blue-700",
  Planned: "bg-zinc-100 text-zinc-600",
  Merged: "bg-violet-50 text-violet-700",
}

const GROUP_DOT_CLASS: Record<TaskGroupName, string> = {
  WaitingForYou: "bg-amber-500",
  Running: "bg-green-500",
  InReview: "bg-blue-500",
  Planned: "bg-zinc-300",
  Merged: "bg-violet-500",
}

const ROW_COLUMNS = "grid-cols-[16px_minmax(0,1fr)_200px_120px]"

function PauseAllButton(props: {
  schedulers: ReadonlyArray<ProjectScheduler>
  pausing: SchedulerPausing
}) {
  const pausing = props.pausing
  const projects = () => props.schedulers.map((scheduler) => scheduler.project)
  const busy = () => {
    const tag = pausing.pausingState()._tag
    return tag === "Pausing" || tag === "Resuming"
  }
  return (
    <>
      <Show when={pausing.pausingState()._tag === "Failed"}>
        <span class="text-xs text-red-700" role="alert">
          Not every project changed. Try again.
        </span>
      </Show>
      <button
        type="button"
        class="flex h-8 items-center gap-2 rounded-2xl border border-zinc-200 px-3 text-sm font-medium hover:bg-zinc-100 disabled:opacity-50"
        disabled={busy() || props.schedulers.length === 0}
        onClick={() =>
          everySchedulerIsPaused(props.schedulers)
            ? pausing.resumeProjects(projects())
            : pausing.pauseProjects(projects())
        }
      >
        {everySchedulerIsPaused(props.schedulers) ? "Resume all" : "Pause all"}
      </button>
    </>
  )
}

function TaskTableRow(props: { row: TaskRow; dotClass: string }) {
  return (
    <a
      href={taskGraphPath(props.row.project.id, props.row.task.requirementId, props.row.task.id)}
      class={`grid min-h-14 ${ROW_COLUMNS} items-center gap-4 border-t border-zinc-100 px-3 hover:bg-zinc-50`}
    >
      <span aria-hidden="true" class={`size-2 rounded-full ${props.dotClass}`} />
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">{props.row.task.spec.title}</span>
        <span class="truncate text-xs text-zinc-500">{taskNote(props.row)}</span>
      </span>
      <span class="truncate text-sm text-zinc-600">{props.row.requirementText}</span>
      <span class="flex items-center gap-2 text-sm text-zinc-700">
        <ProjectIcon appearance={props.row.project.appearance} />
        {props.row.project.name}
      </span>
    </a>
  )
}

function TaskGroupSection(props: { group: TaskGroup; folded: boolean; toggleFolding: () => void }) {
  const count = () =>
    `${props.group.rows.length} ${props.group.rows.length === 1 ? "task" : "tasks"}`
  return (
    <section class="flex flex-col" aria-label={GROUP_LABEL[props.group.name]}>
      <button
        type="button"
        class="flex items-center gap-2 py-2 text-left"
        aria-expanded={props.folded ? "false" : "true"}
        onClick={() => props.toggleFolding()}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          class={`text-zinc-500 ${props.folded ? "-rotate-90" : ""}`}
        >
          <path d="M19 9L12 15L5 9" />
        </svg>
        <span
          class={`rounded-lg px-2 py-1 text-xs font-semibold tracking-wide ${GROUP_PILL_CLASS[props.group.name]}`}
        >
          {GROUP_LABEL[props.group.name]}
        </span>
        <span class="text-xs text-zinc-500">· {count()}</span>
      </button>
      <Show when={!props.folded && props.group.rows.length > 0}>
        <div class={`grid ${ROW_COLUMNS} gap-4 px-3 py-2 text-xs text-zinc-400`}>
          <span />
          <span>Task</span>
          <span>Requirement</span>
          <span>Project</span>
        </div>
        <For each={props.group.rows} keyed={(row) => row.task.id}>
          {(row) => <TaskTableRow row={row()} dotClass={GROUP_DOT_CLASS[props.group.name]} />}
        </For>
      </Show>
    </section>
  )
}

/** The Tasks page under its title: agents at work, "Pause all", project tabs and the groups. */
export function TasksPageOverview() {
  const pausing = createSchedulerPausing()
  const overview = createTaskOverview()
  const tabs = createProjectChoiceTabs()
  const folding = createGroupFolding<TaskGroupName>(["Merged"])
  const projectsWithTasks = () => [
    ...new Map(overview().rows.map((row) => [row.project.id, row.project])).values(),
  ]
  return (
    <Loading fallback={<p class="text-zinc-500">Loading</p>}>
      <div class="flex flex-wrap items-center gap-3">
        <span class="flex h-8 items-center gap-2 text-sm text-zinc-600">
          <span aria-hidden="true" class="size-2 rounded-full bg-green-600" />
          {workingAgentsText(overview().schedulers)}
        </span>
        <span class="grow" />
        <PauseAllButton schedulers={overview().schedulers} pausing={pausing} />
      </div>
      <For each={pausedProjectNotes(overview().schedulers)}>
        {(note) => (
          <p class="-mt-4 text-sm text-amber-700" role="status">
            {note}
          </p>
        )}
      </For>
      <ProjectTabs projects={projectsWithTasks()} tabs={tabs} />
      <div class="flex flex-col gap-4">
        <For each={groupTasks(overview().rows, tabs.projectChoice())} keyed={(group) => group.name}>
          {(group) => (
            <TaskGroupSection
              group={group()}
              folded={folding.isFolded(group().name)}
              toggleFolding={() => folding.toggleFolding(group().name)}
            />
          )}
        </For>
      </div>
    </Loading>
  )
}
