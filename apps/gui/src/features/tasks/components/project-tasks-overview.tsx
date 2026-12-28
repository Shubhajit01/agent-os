import { type ProjectId, taskNumberText } from "@agent-os/domain"
import { For, Loading, Show } from "solid-js"
import { TaskPlanDrawing } from "@/components/empty-state-drawings.tsx"
import { GroupByStatusSwitch } from "@/components/group-by-status-switch.tsx"
import { TokensUsed } from "@/components/tokens-used.tsx"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { createGroupFolding } from "@/lib/group-folding.ts"
import { projectTabPath, taskGraphPath } from "@/lib/screen-paths.ts"
import { matchesSearch } from "@/lib/search-text.ts"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { CollapsibleGroup } from "@/ui/collapsible-group.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { Input } from "@/ui/input.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { SegmentedControl } from "@/ui/segmented-control.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import { VirtualRows } from "@/ui/virtual-rows.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"
import { createTaskOverview } from "../api/task-overview.ts"
import { createSchedulerPausing, type SchedulerPausing } from "../stores/scheduler-pausing.ts"
import { createTaskListGrouping } from "../stores/task-list-grouping.ts"
import { createTaskSearch } from "../stores/task-search.ts"
import { createTaskViewChoice, type TaskView } from "../stores/task-view-choice.ts"
import { pausedProjects } from "../utils/paused-project.ts"
import { taskStatusWords } from "../utils/task-detail.ts"
import { TASK_GROUP_LOOK } from "../utils/task-group-look.ts"
import {
  groupOfTask,
  groupTasks,
  type ProjectScheduler,
  type TaskGroup,
  type TaskGroupName,
  type TaskRow,
  tasksInOneList,
  workingAgentCount,
  workingAgentsText,
} from "../utils/task-groups.ts"
import { PausedProjectNotice } from "./paused-project-notice.tsx"
import { RetryTaskButton } from "./retry-task-button.tsx"
import { TaskBoard } from "./task-board.tsx"
import { TaskRowNote } from "./task-row-note.tsx"
import { UsageLimitNotice } from "./usage-limit-notice.tsx"

const ROW_COLUMNS = "grid-cols-[72px_112px_minmax(0,1fr)_100px]"

/** The requirement stands beside the row's link, because it is a link of its own. */
const REQUIREMENT_COLUMN = "w-28 shrink-0 pr-3 pl-1"

const TASK_VIEWS: ReadonlyArray<{ readonly value: TaskView; readonly label: string }> = [
  { value: "List", label: "List" },
  { value: "Board", label: "Board" },
]

/** Only in a table with a failed task. */
const RETRY_COLUMN = "w-28 shrink-0 pr-3"

/** "Pause project" while the project's tasks may start; a paused project has its own "Resume". */
function PauseProjectButton(props: { scheduler: ProjectScheduler; pausing: SchedulerPausing }) {
  return (
    <Show when={!props.scheduler.status.paused}>
      <Button onClick={() => props.pausing.pauseProject(props.scheduler.project)}>
        Pause project
      </Button>
    </Show>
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

function TaskTableRow(props: { row: TaskRow; hasRetryColumn: boolean }) {
  return (
    <ListRow
      href={taskGraphPath(props.row.project.id, props.row.task.requirementId, props.row.task.id)}
      class={ROW_COLUMNS}
      actions={
        <>
          <span class={`${REQUIREMENT_COLUMN} text-sm text-zinc-600`}>
            <TextWithNumberLinks text={props.row.requirementNumber} links={props.row.numberLinks} />
          </span>
          <Show when={props.hasRetryColumn}>
            <span class={RETRY_COLUMN}>
              <Show when={props.row.canBeRetried}>
                <RetryTaskButton row={props.row} variant="outline" />
              </Show>
            </span>
          </Show>
        </>
      }
    >
      <span class="text-xs whitespace-nowrap text-zinc-500">{taskNumberText(props.row.task)}</span>
      <TaskStatusCell row={props.row} />
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">{props.row.task.spec.title}</span>
        <span class="truncate text-xs text-zinc-500">
          <TaskRowNote row={props.row} />
        </span>
      </span>
      <span class="truncate text-right text-sm text-zinc-600 tabular-nums">
        <TokensUsed on={{ task: props.row.task.id }} />
      </span>
    </ListRow>
  )
}

function TaskTable(props: { rows: ReadonlyArray<TaskRow> }) {
  const hasRetryColumn = () => props.rows.some((row) => row.canBeRetried)
  return (
    <div class="flex flex-col">
      <div class="flex py-2 text-xs text-zinc-400">
        <div class={`grid min-w-0 grow ${ROW_COLUMNS} gap-4 px-3`}>
          <span>Number</span>
          <span>Status</span>
          <span>Task</span>
          <span class="text-right">Used</span>
        </div>
        <span class={REQUIREMENT_COLUMN}>Requirement</span>
        <Show when={hasRetryColumn()}>
          <span class={RETRY_COLUMN} />
        </Show>
      </div>
      <VirtualRows rows={props.rows} keyOf={(row) => row.task.id}>
        {(row) => <TaskTableRow row={row()} hasRetryColumn={hasRetryColumn()} />}
      </VirtualRows>
    </div>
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

function NoTaskYetState(props: { project: ProjectId }) {
  return (
    <EmptyState
      drawing={<TaskPlanDrawing />}
      title="No task yet"
      action={
        <ButtonLink variant="outline" href={projectTabPath(props.project, "requirements")}>
          Open requirements
        </ButtonLink>
      }
    />
  )
}

const taskMatchesSearch = (row: TaskRow, search: string) =>
  matchesSearch(search, [
    taskNumberText(row.task),
    row.task.spec.title,
    taskStatusWords(row),
    row.requirementNumber,
  ])

/** `isSearching`: every group is open, so that no found task hides in a folded one. */
function TaskList(props: {
  rows: ReadonlyArray<TaskRow>
  groups: ReadonlyArray<TaskGroup>
  isSearching: boolean
}) {
  const grouping = createTaskListGrouping()
  const folding = createGroupFolding<TaskGroupName>(["Done"])
  return (
    <Show
      when={grouping.listGrouping() === "GroupedByStatus"}
      fallback={<TaskTable rows={props.rows} />}
    >
      <div class="flex flex-col gap-4">
        <For each={props.groups} keyed={(group) => group.name}>
          {(group) => (
            <TaskGroupSection
              group={group()}
              folded={!props.isSearching && folding.isFolded(group().name)}
              toggleFolding={() => {
                // While the user searches, every group is open: a press changes nothing.
                if (!props.isSearching) folding.toggleFolding(group().name)
              }}
            />
          )}
        </For>
      </div>
    </Show>
  )
}

/** A project's Tasks tab: agents at work, "Pause project", why work is paused, and the tasks. */
export function ProjectTasksOverview(props: { project: ProjectId }) {
  const pausing = createSchedulerPausing()
  const overview = createTaskOverview()
  const grouping = createTaskListGrouping()
  const viewChoice = createTaskViewChoice()
  const projectScheduler = () =>
    overview().schedulers.find((scheduler) => scheduler.project === props.project)
  const projectRows = () => overview().rows.filter((row) => row.project.id === props.project)
  const search = createTaskSearch(() => props.project)
  const foundRows = () => projectRows().filter((row) => taskMatchesSearch(row, search.searchText()))
  const groups = () => groupTasks(foundRows(), props.project)
  return (
    <Loading fallback={<WaitingForContent label="Loading tasks" />}>
      <Show when={projectRows().length > 0} fallback={<NoTaskYetState project={props.project} />}>
        <Show when={projectScheduler()}>
          {(scheduler) => (
            <>
              <div class="flex flex-wrap items-center gap-3">
                <Input
                  variant="search"
                  type="search"
                  aria-label="Search tasks"
                  placeholder="Search tasks"
                  value={search.searchText()}
                  onValueChange={search.searchFor}
                />
                <span class="flex h-8 items-center gap-2 text-sm text-zinc-600">
                  <StatusDot tone={workingAgentCount([scheduler()]) > 0 ? "green" : "gray"} />
                  {workingAgentsText([scheduler()])}
                </span>
                <span class="grow" />
                <Show when={viewChoice.taskView() === "List"}>
                  <GroupByStatusSwitch grouping={grouping} />
                </Show>
                <SegmentedControl
                  label="Show tasks as"
                  items={TASK_VIEWS}
                  value={viewChoice.taskView()}
                  onValueChange={viewChoice.showTasksAs}
                />
                <PauseProjectButton scheduler={scheduler()} pausing={pausing} />
              </div>
              <For
                each={pausedProjects([scheduler()], projectRows())}
                keyed={(paused) => paused.project}
              >
                {(paused) => <PausedProjectNotice paused={paused()} pausing={pausing} />}
              </For>
              <UsageLimitNotice scheduler={scheduler()} pausing={pausing} />
            </>
          )}
        </Show>
        <Show
          when={foundRows().length > 0}
          fallback={<p class="text-sm text-zinc-500">No task matches.</p>}
        >
          <Show
            when={viewChoice.taskView() === "Board"}
            fallback={
              <TaskList
                rows={tasksInOneList(foundRows(), props.project)}
                groups={groups()}
                isSearching={search.isSearching()}
              />
            }
          >
            <TaskBoard groups={groups()} />
          </Show>
        </Show>
      </Show>
    </Loading>
  )
}
