import type { StatusDotTone } from "@/ui/status-dot.tsx"
import type { StatusPillTone } from "@/ui/status-pill.tsx"
import type { TaskGroupName } from "./task-groups.ts"

/** How each task group looks, the same on a project's Tasks tab and on the graph. */
export interface TaskGroupLook {
  /** The group's name on a project's Tasks tab. */
  readonly label: string
  /** The status word of one task in the group: on a graph card and in the detail. */
  readonly statusWords: string
  readonly pillTone: StatusPillTone
  readonly dotTone: StatusDotTone
  readonly textClass: string
}

export const TASK_GROUP_LOOK: Record<TaskGroupName, TaskGroupLook> = {
  WaitingForYou: {
    label: "Waiting for you",
    statusWords: "Waits for you",
    pillTone: "orange",
    dotTone: "amber",
    textClass: "text-amber-700",
  },
  Running: {
    label: "Running",
    statusWords: "Running",
    pillTone: "green",
    dotTone: "green",
    textClass: "text-green-700",
  },
  InReview: {
    label: "In review",
    statusWords: "In review",
    pillTone: "blue",
    dotTone: "blue",
    textClass: "text-blue-700",
  },
  Planned: {
    label: "Planned",
    statusWords: "Planned",
    pillTone: "gray",
    dotTone: "gray",
    textClass: "text-zinc-500",
  },
  Done: {
    label: "Done",
    statusWords: "Done",
    pillTone: "violet",
    dotTone: "violet",
    textClass: "text-violet-700",
  },
}
