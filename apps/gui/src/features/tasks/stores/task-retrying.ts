import { type ProjectId, type TaskInList, taskNumberText } from "@agent-os/domain"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { retriedTask } from "../utils/expected-tasks.ts"

export interface TaskRetrying {
  /** `task.retry`. The task shows as planned at once. */
  readonly retryTask: (project: ProjectId, task: TaskInList) => void
}

/** "Try again" on a failed task. */
export function createTaskRetrying(): TaskRetrying {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  return {
    retryTask: (project, task) =>
      changeAtOnce({
        expectedChanges: retriedTask(project, task),
        save: daemon["task.retry"]({ project, task: task.id }),
        whenNotSaved: showNoticeWhenNotSaved(`${taskNumberText(task)} did not start again`),
      }),
  }
}
