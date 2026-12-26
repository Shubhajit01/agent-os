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
import { Label } from "@/ui/label.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import { Switch as OnOffSwitch } from "@/ui/switch.tsx"
import { createTaskOverview } from "../api/task-overview.ts"
import { createSchedulerPausing, type SchedulerPausing } from "../stores/scheduler-pausing.ts"
import { createTaskListGrouping } from "../stores/task-list-grouping.ts"
import { pausedProjects } from "../utils/paused-project.ts"
import { taskStatusWords } from "../utils/task-detail.ts"
import { TASK_GROUP_LOOK } from "../utils/task-group-look.ts"
import {
  agentWorksOnTask,
  everySchedulerIsPaused,
  groupOfTask,
  groupTasks,
  type ProjectScheduler,
  type TaskGroup,
  type TaskGroupName,
  type TaskRow,
  taskNote,
  tasksInOneList,
  workingAgentCount,
  workingAgentsText,
} from "../utils/task-groups.ts"
import { NewestAgentActivity } from "./agent-activity-log.tsx"
import { PausedProjectNotice } from "./paused-project-notice.tsx"

const ROW_COLUMNS = "grid-cols-[112px_minmax(0,1fr)_200px_120px_100px]"

/** "Pause all", or "Resume all" for two or more projects: one paused project has its own "Resume". */
function PauseAllButton(props: {
  schedulers: ReadonlyArray<ProjectScheduler>
  pausing: SchedulerPausing
}) {
  const projects = () => props.schedulers.map((scheduler) => scheduler.project)
  const everyProjectIsPaused = () => everySchedulerIsPaused(props.schedulers)
  const stateIs = (tag: "Pausing" | "Resuming") => props.pausing.pausingState()._tag === tag
  return (
    <>
      <Show when={props.pausing.pausingState()._tag === "Failed"}>
        <AlertText>Not every project changed. Try again.</AlertText>
      </Show>
      <Switch>
        <Match when={!everyProjectIsPaused()}>
          <Button busy={stateIs("Pausing")} onClick={() => props.pausing.pauseProjects(projects())}>
            Pause all
          </Button>
        </Match>
        <Match when={props.schedulers.length > 1}>
          <Button
            busy={stateIs("Resuming")}
            onClick={() => props.pausing.resumeProjects(projects())}
          >
            Resume all
          </Button>
        </Match>
      </Switch>
    </>
  )
}

function TaskStatusCell(props: { row: TaskRow }) {
  const look = () => TASK_GROUP_LOOK[groupOfTask(props.row) ?? "Planned"]
  return (
    <span class={`flex items-center gap-2 text-xs font-medium ${look().textClass}`}>
      <StatusDot tone={look().dotTone} />
      {taskStatusWords(props.row)}
    </span>
  )
}

/** The question that blocks the task comes first; then, while an agent works, its newest step. */
function TaskRowNote(props: { row: TaskRow }) {
  const attemptToFollow = () =>
    props.row.blockingQuestion === undefined && agentWorksOnTask(props.row.task)
      ? props.row.task.attempts
      : undefined
  return (
    <Show when={attemptToFollow()} keyed fallback={taskNote(props.row)}>
      <NewestAgentActivity row={props.row} textBeforeFirstActivity={taskNote(props.row)} />
    </Show>
  )
}

function TaskTableRow(props: { row: TaskRow }) {
  return (
    <ListRow
      href={taskGraphPath(props.row.project.id, props.row.task.requirementId, props.row.task.id)}
      class={ROW_COLUMNS}
    >
      <TaskStatusCell row={props.row} />
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">{props.row.task.spec.title}</span>
        <span class="truncate text-xs text-zinc-500">
          <TaskRowNote row={props.row} />
        </span>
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

function TaskTable(props: { rows: ReadonlyArray<TaskRow> }) {
  return (
    <div class="flex flex-col">
      <div class={`grid ${ROW_COLUMNS} gap-4 px-3 py-2 text-xs text-zinc-400`}>
        <span>Status</span>
        <span>Task</span>
        <span>Requirement</span>
        <span>Project</span>
        <span class="text-right">Spent</span>
      </div>
      <For each={props.rows} keyed={(row) => row.task.id}>
        {(row) => <TaskTableRow row={row()} />}
      </For>
    </div>
  )
}

function GroupByStatusSwitch(props: { grouping: ReturnType<typeof createTaskListGrouping> }) {
  return (
    <span class="flex items-center gap-2">
      <Label for="group-tasks-by-status">Group by status</Label>
      <OnOffSwitch
        id="group-tasks-by-status"
        label="Group by status"
        checked={props.grouping.taskListGrouping() === "GroupedByStatus"}
        onCheckedChange={(isOn) =>
          isOn ? props.grouping.groupByStatus() : props.grouping.showInOneList()
        }
      />
    </span>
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
        <TaskTable rows={props.group.rows} />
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

/** The Tasks page under its title: agents at work, "Pause all", paused projects, and the tasks. */
export function TasksPageOverview() {
  const pausing = createSchedulerPausing()
  const overview = createTaskOverview()
  const tabs = createProjectChoiceTabs()
  const grouping = createTaskListGrouping()
  const folding = createGroupFolding<TaskGroupName>(["Done"])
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
                <StatusDot tone={workingAgentCount(overview().schedulers) > 0 ? "green" : "gray"} />
                {workingAgentsText(overview().schedulers)}
              </span>
              <span class="grow" />
              <GroupByStatusSwitch grouping={grouping} />
              <PauseAllButton schedulers={overview().schedulers} pausing={pausing} />
            </div>
            <For
              each={pausedProjects(overview().schedulers, overview().rows)}
              keyed={(paused) => paused.project}
            >
              {(paused) => <PausedProjectNotice paused={paused()} pausing={pausing} />}
            </For>
            <ProjectTabs projects={projectsWithTasks()} tabs={tabs}>
              <Show
                when={grouping.taskListGrouping() === "GroupedByStatus"}
                fallback={
                  <TaskTable rows={tasksInOneList(overview().rows, tabs.projectChoice())} />
                }
              >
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
              </Show>
            </ProjectTabs>
          </Show>
        </Match>
      </Switch>
    </Loading>
  )
}
