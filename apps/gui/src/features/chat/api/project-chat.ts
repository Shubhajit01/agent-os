import type {
  ProjectChatPage,
  ProjectId,
  Requirement,
  SchedulerStatus,
  TaskInList,
} from "@agent-os/domain"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"

/**
 * The newest messages of a project's chat, the requirements and tasks that they name, and the
 * scheduler, which says if a pause that they tell of is still on.
 */
export interface ProjectChatData {
  readonly page: ProjectChatPage
  readonly requirements: ReadonlyArray<Requirement>
  readonly tasks: ReadonlyArray<TaskInList>
  readonly scheduler: SchedulerStatus
}

export const projectChatQuestion = (project: ProjectId): DaemonQuestion<ProjectChatData> => ({
  key: `chat of ${project}`,
  ask: (daemon: DaemonClient) =>
    Effect.all(
      {
        page: daemon["projectChat.messages"]({ project }),
        requirements: daemon["requirement.list"]({ project }),
        tasks: daemon["task.list"]({ project }),
        scheduler: daemon["scheduler.status"]({ project }),
      },
      { concurrency: "unbounded" },
    ),
})

/** It loads again after each change that the daemon reports. Read it under `Loading`. */
export function createProjectChatData(project: ProjectId): Accessor<ProjectChatData> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return projectChatQuestion(project)
  })
}
