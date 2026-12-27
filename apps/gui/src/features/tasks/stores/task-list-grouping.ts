import { type Accessor, createSignal } from "solid-js"

/** How a project's Tasks tab shows the tasks: in one list, or in one group for each status. */
export type TaskListGrouping = "OneList" | "GroupedByStatus"

const [taskListGrouping, setTaskListGrouping] = createSignal<TaskListGrouping>("OneList")

/** The user's choice stays while the app is open, so it is the same after a look at one task. */
export const createTaskListGrouping = (): {
  readonly taskListGrouping: Accessor<TaskListGrouping>
  readonly showInOneList: () => void
  readonly groupByStatus: () => void
} => ({
  taskListGrouping,
  showInOneList: () => setTaskListGrouping("OneList"),
  groupByStatus: () => setTaskListGrouping("GroupedByStatus"),
})
