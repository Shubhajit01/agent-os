import { For, Loading, Match, Show, Switch } from "solid-js"
import { TaskPlanDrawing } from "@/components/empty-state-drawings.tsx"
import { GroupedListLoading } from "@/components/grouped-list-loading.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { NoProjectYetState } from "@/components/no-project-yet-state.tsx"
import { ProjectTabs } from "@/components/project-tabs.tsx"
import { SpentAmount } from "@/components/spent-amount.tsx"
import { createGroupFolding } from "@/lib/group-folding.ts"
import { createProjectChoiceTabs } from "@/lib/project-choice.ts"
import { taskGraphPath } from "@/lib/screen-paths.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { CollapsibleGroup } from "@/ui/collapsible-group.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { StatusDot, type StatusDotTone } from "@/ui/status-dot.tsx"
import { createTaskOverview } from "../api/task-overview.ts"
import { createSchedulerPausing, type SchedulerPausing } from "../stores/scheduler-pausing.ts"
import { TASK_GROUP_LOOK } from "../utils/task-group-look.ts"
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

const ROW_COLUMNS = "grid-cols-[16px_minmax(0,1fr)_200px_120px_100px]"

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
        <AlertText>Not every project changed. Try again.</AlertText>
      </Show>
      <Button
        disabled={busy() || props.schedulers.length === 0}
        onClick={() =>
          everySchedulerIsPaused(props.schedulers)
            ? pausing.resumeProjects(projects())
            : pausing.pauseProjects(projects())
        }
      >
        {everySchedulerIsPaused(props.schedulers) ? "Resume all" : "Pause all"}
      </Button>
    </>
  )
}

function TaskTableRow(props: { row: TaskRow; dotTone: StatusDotTone }) {
  return (
    <ListRow
      href={taskGraphPath(props.row.project.id, props.row.task.requirementId, props.row.task.id)}
      class={ROW_COLUMNS}
    >
      <StatusDot tone={props.dotTone} />
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">{props.row.task.spec.title}</span>
        <span class="truncate text-xs text-zinc-500">{taskNote(props.row)}</span>
      </span>
      <span class="truncate text-sm text-zinc-600">{props.row.requirementName}</span>
      <span class="flex items-center gap-2 text-sm text-zinc-700">
        <ProjectIcon appearance={props.row.project.appearance} />
        {props.row.project.name}
      </span>
      <span class="truncate text-right text-sm text-zinc-600 tabular-nums">
        <SpentAmount on={{ task: props.row.task.id }} />
      </span>
    </ListRow>
  )
}

function TaskGroupSection(props: { group: TaskGroup; folded: boolean; toggleFolding: () => void }) {
  const count = () =>
    `${props.group.rows.length} ${props.group.rows.length === 1 ? "task" : "tasks"}`
  return (
    <CollapsibleGroup
      name={TASK_GROUP_LOOK[props.group.name].label}
      tone={TASK_GROUP_LOOK[props.group.name].pillTone}
      count={`· ${count()}`}
      open={!props.folded}
      onOpenChange={() => props.toggleFolding()}
    >
      <Show when={props.group.rows.length > 0}>
        <div class={`grid ${ROW_COLUMNS} gap-4 px-3 py-2 text-xs text-zinc-400`}>
          <span />
          <span>Task</span>
          <span>Requirement</span>
          <span>Project</span>
          <span class="text-right">Spent</span>
        </div>
        <For each={props.group.rows} keyed={(row) => row.task.id}>
          {(row) => (
            <TaskTableRow row={row()} dotTone={TASK_GROUP_LOOK[props.group.name].dotTone} />
          )}
        </For>
      </Show>
    </CollapsibleGroup>
  )
}

function NoTaskYetState() {
  return (
    <EmptyState
      drawing={<TaskPlanDrawing />}
      title="No task yet"
      action={
        <ButtonLink variant="outline" href="/requirements">
          Open requirements
        </ButtonLink>
      }
    />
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
    <Loading fallback={<GroupedListLoading label="Loading tasks" groupCount={3} />}>
      <Switch>
        <Match when={overview().readableProjectCount === 0}>
          <NoProjectYetState />
        </Match>
        <Match when={overview().readableProjectCount > 0}>
          <Show when={overview().rows.length > 0} fallback={<NoTaskYetState />}>
            <div class="flex flex-wrap items-center gap-3">
              <span class="flex h-8 items-center gap-2 text-sm text-zinc-600">
                <StatusDot tone="green" />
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
            <ProjectTabs projects={projectsWithTasks()} tabs={tabs}>
              <div class="flex flex-col gap-4">
                <For
                  each={groupTasks(overview().rows, tabs.projectChoice())}
                  keyed={(group) => group.name}
                >
                  {(group) => (
                    <TaskGroupSection
                      group={group()}
                      folded={folding.isFolded(group().name)}
                      toggleFolding={() => folding.toggleFolding(group().name)}
                    />
                  )}
                </For>
              </div>
            </ProjectTabs>
          </Show>
        </Match>
      </Switch>
    </Loading>
  )
}
