import { createGroupFolding } from "@/lib/group-folding.ts"

/** The cards of a task's detail. */
export type TaskDetailCard = "WhyItIsHere" | "AgentActivity" | "DoneWhen"

/** Which cards of the task's detail are folded. The choice stays when the user opens another task. */
export const createTaskDetailFolding = () => createGroupFolding<TaskDetailCard>([])
