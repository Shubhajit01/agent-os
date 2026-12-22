import { DaemonClient } from "@agent-os/daemon"
import type { Task } from "@agent-os/domain"
import { Console, Effect } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

const waitsForText = (task: Task) =>
  task.dependsOn.length === 0 ? "" : `  (after ${task.dependsOn.join(", ")})`

const pullRequestText = (task: Task) =>
  task.pr === undefined ? "" : `  PR #${task.pr.number} ${task.pr.url}`

const reworkRoundsText = (task: Task) =>
  task.reworkRounds === 0 ? "" : `  (sent back ${task.reworkRounds}x)`

const lastAttemptText = (task: Task) =>
  task.attempts === 0
    ? ""
    : `  [attempt ${task.attempts}${task.note === undefined ? "" : `: ${task.note}`}]`

/**
 * One task: id, status, title, and the tasks it waits for. With a PR also its number and link,
 * and how many times the review sent the task back to the agent. After the first attempt also
 * the attempt number and the last note (why it ended or went back to ready).
 */
export const taskLine = (task: Task) =>
  `${task.id}  ${task.status}  ${task.spec.title}` +
  waitsForText(task) +
  pullRequestText(task) +
  reworkRoundsText(task) +
  lastAttemptText(task)

// agent-os tasks
export const tasks = Command.make("tasks", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const all = yield* (yield* DaemonClient).taskList(yield* currentProject)
      if (all.length === 0) {
        return yield* Console.log("No tasks. Plan a locked requirement: agent-os req plan <id>")
      }
      // Grouped by requirement, in the order of the first task of each.
      const byRequirement = new Map<string, Array<Task>>()
      for (const t of all) {
        byRequirement.set(t.requirementId, [...(byRequirement.get(t.requirementId) ?? []), t])
      }
      yield* Console.log(
        [...byRequirement]
          .flatMap(([requirement, list]) => [
            `${requirement}:`,
            ...list.map((t) => `  ${taskLine(t)}`),
          ])
          .join("\n"),
      )
    }),
  ),
).pipe(Command.withDescription("List the tasks of the project of this folder."))
