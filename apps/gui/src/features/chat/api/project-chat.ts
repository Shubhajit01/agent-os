import type { ProjectChatPage, ProjectId, Requirement } from "@agent-os/domain"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"

/** The newest messages of a project's chat, and the requirements that they name. */
export interface ProjectChatData {
  readonly page: ProjectChatPage
  readonly requirements: ReadonlyArray<Requirement>
}

export const projectChatQuestion = (project: ProjectId): DaemonQuestion<ProjectChatData> => ({
  key: `chat of ${project}`,
  ask: (daemon: DaemonClient) =>
    Effect.all(
      {
        page: daemon["projectChat.messages"]({ project }),
        requirements: daemon["requirement.list"]({ project }),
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
