import type { Change } from "./Changes.ts"
import type { PermissionRequest } from "./Permission.ts"

/** The text of one OS notification. */
export interface DesktopAlert {
  readonly title: string
  readonly body: string
}

/** An OS notification shows only a few lines; a long question is cut here. */
const LONGEST_ALERT_BODY = 200

const shortened = (text: string) =>
  text.length <= LONGEST_ALERT_BODY ? text : `${text.slice(0, LONGEST_ALERT_BODY - 1)}…`

/**
 * The alert for a change that blocks work (`attentionLevelOfChange` gives `blocksWork`), or
 * `undefined` for any other change. The title names the project, so the user knows where to go.
 */
export const desktopAlertOfChange = (
  projectName: string,
  change: Change,
): DesktopAlert | undefined => {
  switch (change.type) {
    case "discussion.opened":
      return {
        title: `${projectName}: an agent asks you`,
        body: shortened(change.payload.question),
      }
    case "requirement.plan.approval.asked":
      return {
        title: `${projectName}: a plan waits for you`,
        body: "Approve the plan, or turn it down, before its tasks start.",
      }
    default:
      return undefined
  }
}

/** The alert for a tool call that waits for the user's answer. */
export const desktopAlertOfPermissionRequest = (
  projectName: string,
  request: PermissionRequest,
): DesktopAlert => ({
  title: `${projectName}: an agent asks to use a tool`,
  body: shortened(request.toolCall.title),
})
