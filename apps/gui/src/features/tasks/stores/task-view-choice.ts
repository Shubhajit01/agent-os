import { createSignal } from "solid-js"

/** How a project's Tasks tab shows the tasks: in a list, or on a board with a column for each status. */
export type TaskView = "List" | "Board"

const [taskView, setTaskView] = createSignal<TaskView>("List")

/** The choice stays while the app is open, so it is the same after a look at one task. */
export const createTaskViewChoice = () => ({
  taskView,
  showTasksAs: (view: TaskView) => setTaskView(view),
})
