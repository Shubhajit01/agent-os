import { DaemonClient } from "@agent-os/daemon"
import {
  type Requirement,
  requirementNumberText,
  type TaskInList,
  taskCanBeRetried,
  taskNumberText,
} from "@agent-os/domain"
import { Console, Effect } from "effect"
import { Argument, Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"
import { findTask } from "./FindByNumber.ts"

const waitsForText = (task: TaskInList, projectTasks: ReadonlyArray<TaskInList>) => {
  const neededTasks = projectTasks.filter((other) => task.dependsOn.includes(other.id))
  return neededTasks.length === 0 ? "" : `  (after ${neededTasks.map(taskNumberText).join(", ")})`
}

const pullRequestText = (task: TaskInList) =>
  task.pr === undefined ? "" : `  PR #${task.pr.number} ${task.pr.url}`

const reworkRoundsText = (task: TaskInList) =>
  task.reworkRounds === 0 ? "" : `  (sent back ${task.reworkRounds}x)`

const lastAttemptText = (task: TaskInList) =>
  task.attempts === 0
    ? ""
    : `  [attempt ${task.attempts}${task.note === undefined ? "" : `: ${task.note}`}]`

/**
 * One task: number, status, title, and the tasks it waits for. With a PR also its number and link,
 * and how many times the review sent the task back to the agent. After the first attempt also
 * the attempt number and the last note (why it ended or went back to ready).
 */
export const taskLine = (task: TaskInList, projectTasks: ReadonlyArray<TaskInList>) =>
  `${taskNumberText(task)}  ${task.status}  ${task.spec.title}` +
  waitsForText(task, projectTasks) +
  pullRequestText(task) +
  reworkRoundsText(task) +
  lastAttemptText(task)

/** The command for a failed task that the user can try again; empty when there is none. */
export const failedTasksHint = (
  projectTasks: ReadonlyArray<TaskInList>,
  requirements: ReadonlyArray<Requirement>,
): ReadonlyArray<string> => {
  const retryableTask = projectTasks.find((task) =>
    requirements.some(
      (requirement) => requirement.id === task.requirementId && taskCanBeRetried(task, requirement),
    ),
  )
  return retryableTask === undefined
    ? []
    : ["", `To try a failed task again: agent-os tasks retry ${taskNumberText(retryableTask)}`]
}

// agent-os tasks retry <task>
const retry = Command.make("retry", { task: Argument.String("task") }, ({ task }) =>
  withExplain(
    Effect.gen(function* () {
      const project = yield* currentProject
      const failedTask = yield* findTask(project, task)
      const client = yield* DaemonClient
      yield* client.taskRetry(project, failedTask.id)
      const { paused } = yield* client.schedulerStatus(project)
      yield* Console.log(
        `${taskNumberText(failedTask)} is planned again. The agent goes on from the work on its branch.` +
          (paused ? "\nThe project is paused. To start it: agent-os scheduler resume" : ""),
      )
    }),
  ),
).pipe(Command.withDescription("Try a failed task again."))

// agent-os tasks
export const tasks = Command.make("tasks", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const project = yield* currentProject
      const client = yield* DaemonClient
      const all = yield* client.taskList(project)
      if (all.length === 0) {
        return yield* Console.log("No tasks. Plan a locked requirement: agent-os req plan <id>")
      }
      const requirements = yield* client.requirementList(project)
      yield* Console.log(
        requirements
          .map((requirement) => ({
            requirement,
            tasks: all.filter((task) => task.requirementId === requirement.id),
          }))
          .filter(({ tasks }) => tasks.length > 0)
          .flatMap(({ requirement, tasks }) => [
            `${requirementNumberText(requirement)}:`,
            ...tasks.map((task) => `  ${taskLine(task, all)}`),
          ])
          .concat(failedTasksHint(all, requirements))
          .join("\n"),
      )
    }),
  ),
).pipe(
  Command.withDescription("List the tasks of the project of this folder."),
  Command.withSubcommands([retry]),
)
