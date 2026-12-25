import type { TaskGroupName } from "./task-groups.ts"

/** How each task group looks, the same on the Tasks page and on the graph. */
export interface TaskGroupLook {
  /** The group's name on the Tasks page. */
  readonly label: string
  /** The status word of one task in the group: on a graph card and in the detail. */
  readonly statusWords: string
  readonly pillClass: string
  readonly dotClass: string
  readonly textClass: string
}

export const TASK_GROUP_LOOK: Record<TaskGroupName, TaskGroupLook> = {
  WaitingForYou: {
    label: "WAITING FOR YOU",
    statusWords: "Waits for you",
    pillClass: "bg-orange-50 text-orange-700",
    dotClass: "bg-amber-500",
    textClass: "text-amber-700",
  },
  Running: {
    label: "RUNNING",
    statusWords: "Running",
    pillClass: "bg-green-50 text-green-700",
    dotClass: "bg-green-500",
    textClass: "text-green-700",
  },
  InReview: {
    label: "IN REVIEW",
    statusWords: "In review",
    pillClass: "bg-blue-50 text-blue-700",
    dotClass: "bg-blue-500",
    textClass: "text-blue-700",
  },
  Planned: {
    label: "PLANNED",
    statusWords: "Planned",
    pillClass: "bg-zinc-100 text-zinc-600",
    dotClass: "bg-zinc-300",
    textClass: "text-zinc-500",
  },
  Merged: {
    label: "MERGED",
    statusWords: "Merged",
    pillClass: "bg-violet-50 text-violet-700",
    dotClass: "bg-violet-500",
    textClass: "text-violet-700",
  },
}
