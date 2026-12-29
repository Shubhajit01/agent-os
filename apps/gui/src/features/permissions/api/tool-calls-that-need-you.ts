import type { ProjectId } from "@agent-os/domain"
import { type Accessor, createMemo } from "solid-js"
import type { NeedsYouItem } from "@/components/needs-you-rows.tsx"
import { projectTabPath } from "@/lib/screen-paths.ts"
import { createToolCallAnswers } from "../stores/tool-call-answers.ts"
import { createProjectPermissions, waitingToolCallsOf } from "./permission-overviews.ts"

/**
 * The tool calls that the agents of `project` wait on, oldest first. The user allows or denies each
 * one once in its row, or opens the Permissions tab for the other answers. Read it under `Loading`.
 */
export function createToolCallsThatNeedYou(
  project: ProjectId,
): Accessor<ReadonlyArray<NeedsYouItem>> {
  const allPermissions = createProjectPermissions()
  const answers = createToolCallAnswers()
  return createMemo(() =>
    waitingToolCallsOf(
      allPermissions().filter((permissions) => permissions.project.id === project),
    ).map((waiting) => ({
      key: waiting.request.id,
      whatItWaitsFor: "The agent waits for your answer",
      title: waiting.request.toolCall.title,
      href: projectTabPath(project, "permissions"),
      detail: waiting.request.toolCall.subject,
      answers: [
        { label: "Allow once", press: () => answers.sendAnswer(waiting.request.id, "AllowOnce") },
        { label: "Deny", press: () => answers.sendAnswer(waiting.request.id, "DenyOnce") },
      ],
    })),
  )
}
