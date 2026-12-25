import type { ChangeThatBlocksWork, ChangeTypeThatBlocksWork } from "./Attention.ts"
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
 * The alert text for each change type that blocks work. Keyed by `ChangeTypeThatBlocksWork`, so a
 * new change type at `blocksWork` must get its text here. The title names the project, so the
 * user knows where to go.
 */
const alertOfChangeType: {
  readonly [Type in ChangeTypeThatBlocksWork]: (
    projectName: string,
    change: Extract<ChangeThatBlocksWork, { readonly type: Type }>,
  ) => DesktopAlert
} = {
  "discussion.opened": (projectName, change) => ({
    title: `${projectName}: an agent asks you`,
    body: shortened(change.payload.question),
  }),
  "requirement.plan.approval.asked": (projectName) => ({
    title: `${projectName}: a plan waits for you`,
    body: "Approve the plan, or turn it down, before its tasks start.",
  }),
}

/** The alert for a change that blocks work (`changeBlocksWork`). */
export const desktopAlertOfChange = (
  projectName: string,
  change: ChangeThatBlocksWork,
): DesktopAlert =>
  (alertOfChangeType[change.type] as (name: string, change: ChangeThatBlocksWork) => DesktopAlert)(
    projectName,
    change,
  )

/** The alert for a tool call that waits for the user's answer. */
export const desktopAlertOfPermissionRequest = (
  projectName: string,
  request: PermissionRequest,
): DesktopAlert => ({
  title: `${projectName}: an agent asks to use a tool`,
  body: shortened(request.toolCall.title),
})
