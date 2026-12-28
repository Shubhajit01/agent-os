import {
  type ProjectId,
  type RequirementId,
  requirementDisplayName,
  requirementNumberText,
  type TaskId,
} from "@agent-os/domain"
import { useNavigate } from "@solidjs/router"
import { For, Loading, Show } from "solid-js"
import { TokensUsedWithDetails } from "@/components/tokens-used.tsx"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { projectTabPath, taskGraphPath } from "@/lib/screen-paths.ts"
import { Button } from "@/ui/button.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"
import { createRequirementTaskGraph } from "../api/requirement-task-graph.ts"
import { createSchedulerPausing } from "../stores/scheduler-pausing.ts"
import { pausedProjects } from "../utils/paused-project.ts"
import { doneCountText } from "../utils/task-detail.ts"
import { PausedProjectNotice } from "./paused-project-notice.tsx"
import { TaskDetailAside } from "./task-detail-aside.tsx"
import { TaskGraphCanvas } from "./task-graph-canvas.tsx"

/** One requirement's tasks as a graph, with the chosen task's detail on the right. */
export function RequirementTaskGraphView(props: {
  project: ProjectId
  requirement: RequirementId
  chosenTask: TaskId | undefined
}) {
  const graph = createRequirementTaskGraph(props.project, props.requirement)
  const pausing = createSchedulerPausing(props.requirement)
  const chosenRow = () => graph().rows.find((row) => row.task.id === props.chosenTask)
  const navigate = useNavigate()
  const pathOfTask = (task: TaskId) => taskGraphPath(props.project, props.requirement, task)
  const requirementTasks = () => graph().rows.map((row) => row.task)
  return (
    <Loading fallback={<WaitingForContent label="Loading the tasks" />}>
      <header class="flex min-h-16 flex-wrap items-center gap-3 border-b border-line px-8">
        <a href={projectTabPath(props.project, "tasks")} class="text-sm text-zinc-500">
          Tasks
        </a>
        <span aria-hidden="true" class="text-zinc-400">
          ›
        </span>
        <span class="text-sm text-zinc-500">
          <TextWithNumberLinks
            text={requirementNumberText(graph().requirement)}
            links={graph().scheduler.numberLinks}
          />
        </span>
        <h2 class="max-w-120 min-w-0 truncate text-sm font-medium">
          {requirementDisplayName(graph().requirement)}
        </h2>
        <span class="grow" />
        <span class="text-sm text-zinc-600">
          <TokensUsedWithDetails on={{ requirement: props.requirement }} />
        </span>
        <span class="text-sm text-zinc-600">{doneCountText(requirementTasks())}</span>
        <Show when={!graph().scheduler.status.paused}>
          <Button onClick={() => pausing.pauseProject(props.project)}>Pause project</Button>
        </Show>
      </header>
      <For
        each={pausedProjects([graph().scheduler], graph().projectRows)}
        keyed={(paused) => paused.project}
      >
        {(paused) => (
          <div class="border-b border-line p-4">
            <PausedProjectNotice paused={paused()} pausing={pausing} />
          </div>
        )}
      </For>
      <div class="flex min-h-0 grow">
        <TaskGraphCanvas
          requirement={props.requirement}
          rows={graph().rows}
          chosenTask={props.chosenTask}
          hrefOfTask={pathOfTask}
        />
        <Show when={chosenRow()}>
          {(row) => (
            <TaskDetailAside
              row={row()}
              requirementRows={graph().rows}
              openTask={(task) => navigate(pathOfTask(task))}
            />
          )}
        </Show>
      </div>
    </Loading>
  )
}
