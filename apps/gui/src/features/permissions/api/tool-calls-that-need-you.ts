import type { ProjectId } from "@agent-os/domain"
import { type Accessor, createMemo } from "solid-js"
import type { NeedsYouItem } from "@/components/needs-you-cards.tsx"
import { projectTabPath } from "@/lib/screen-paths.ts"
import { createProjectPermissions, waitingToolCallsOf } from "./permission-overviews.ts"

/**
 * The tool calls that the agents of `project` wait on, oldest first. Each opens the Permissions
 * tab, where the user answers. Read it under `Loading`.
 */
export function createToolCallsThatNeedYou(
  project: ProjectId,
): Accessor<ReadonlyArray<NeedsYouItem>> {
  const allPermissions = createProjectPermissions()
  return createMemo(() =>
    waitingToolCallsOf(
      allPermissions().filter((permissions) => permissions.project.id === project),
    ).map((waiting) => ({
      key: waiting.request.id,
      whatItWaitsFor: "The agent waits for your answer",
      title: waiting.request.toolCall.title,
      href: projectTabPath(project, "permissions"),
    })),
  )
}
