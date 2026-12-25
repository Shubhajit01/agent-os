import { type Accessor, createMemo } from "solid-js"
import { layOutTaskGraph, type TaskGraphLayout } from "../utils/task-graph-layout.ts"
import type { TaskRow } from "../utils/task-groups.ts"

/** Where the task cards go, laid out again when the rows change. Read it under `Loading`. */
export function createTaskGraphPlacement(
  rows: Accessor<ReadonlyArray<TaskRow>>,
): Accessor<TaskGraphLayout<TaskRow>> {
  return createMemo(() => layOutTaskGraph(rows()))
}
