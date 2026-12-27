import { DaemonClient } from "@agent-os/daemon"
import { requirementNumberText, type Task, taskNumberText } from "@agent-os/domain"
import { Console, Effect } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

const waitsForText = (task: Task, projectTasks: ReadonlyArray<Task>) => {
  const neededTasks = projectTasks.filter((other) => task.dependsOn.includes(other.id))
  return neededTasks.length === 0 ? "" : `  (after ${neededTasks.map(taskNumberText).join(", ")})`
}

const pullRequestText = (task: Task) =>
  task.pr === undefined ? "" : `  PR #${task.pr.number} ${task.pr.url}`

const reworkRoundsText = (task: Task) =>
  task.reworkRounds === 0 ? "" : `  (sent back ${task.reworkRounds}x)`

const lastAttemptText = (task: Task) =>
  task.attempts === 0
    ? ""
    : `  [attempt ${task.attempts}${task.note === undefined ? "" : `: ${task.note}`}]`

/**
 * One task: number, status, title, and the tasks it waits for. With a PR also its number and link,
 * and how many times the review sent the task back to the agent. After the first attempt also
 * the attempt number and the last note (why it ended or went back to ready).
 */
export const taskLine = (task: Task, projectTasks: ReadonlyArray<Task>) =>
  `${taskNumberText(task)}  ${task.status}  ${task.spec.title}` +
  waitsForText(task, projectTasks) +
  pullRequestText(task) +
  reworkRoundsText(task) +
  lastAttemptText(task)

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
          .join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("List the tasks of the project of this folder."))
