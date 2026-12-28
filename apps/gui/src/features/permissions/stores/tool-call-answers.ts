import type { PermissionAnswer, PermissionRequestId } from "@agent-os/domain"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { withoutWaitingToolCall } from "../utils/expected-permissions.ts"

export interface ToolCallAnswers {
  /** `permission.answer`. The request leaves the list at once, and is back when it was not sent. */
  readonly sendAnswer: (request: PermissionRequestId, answer: PermissionAnswer) => void
}

/** The answer buttons of the tool calls that wait for the user. */
export function createToolCallAnswers(): ToolCallAnswers {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  return {
    sendAnswer: (request, answer) =>
      changeAtOnce({
        expectedChanges: [withoutWaitingToolCall(request)],
        save: daemon["permission.answer"]({ request, answer }),
        whenNotSaved: showNoticeWhenNotSaved("The agent did not get your answer"),
      }),
  }
}
