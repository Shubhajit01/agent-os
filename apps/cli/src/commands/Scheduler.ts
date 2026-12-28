import { DaemonClient } from "@agent-os/daemon"
import {
  type PauseReason,
  type ProjectId,
  type ReviewStatus,
  type SchedulerStatus,
  type TaskInList,
  taskNumberText,
} from "@agent-os/domain"
import { Console, DateTime, Effect } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"
import { currentProject } from "./CurrentProject.ts"

/** Why the scheduler paused, in a few words: "paused by the user", or the error's code and text. */
export const pauseReasonText = (reason: PauseReason) => {
  if (reason._tag === "PausedByUser") return "paused by the user"
  return reason.message === "" || reason.message === reason.errorCode
    ? reason.errorCode
    : `${reason.errorCode}: ${reason.message}`
}

/** One line: what the scheduler does with the PRs of verified tasks. */
export const reviewStatusLine = (review: ReviewStatus | undefined) => {
  if (review === undefined) return "Review: not started yet."
  switch (review._tag) {
    case "CheckingPullRequests":
      return "Review: checks the PRs now."
    case "WaitingForForgeChanges":
      return `Review: waits for forge changes. Next check in ${review.secondsToNextCheck} s or less.`
    case "ForgeUnreachable":
      return `Review: the forge did not answer (${review.reason}). Next try in ${review.secondsToNextTry} s or less.`
    case "Paused":
      return `Review: paused: ${pauseReasonText(review.reason)}.`
  }
}

const numberTextOfTask = (id: TaskInList["id"], projectTasks: ReadonlyArray<TaskInList>) => {
  const found = projectTasks.find((task) => task.id === id)
  return found === undefined ? id : taskNumberText(found)
}

/**
 * What `agent-os scheduler status` shows: paused or not, the limit, the attempts in flight, and
 * what it does with the PRs.
 */
export const schedulerStatusText = (
  status: SchedulerStatus,
  projectTasks: ReadonlyArray<TaskInList>,
) =>
  [
    status.paused
      ? `Paused: ${status.reason === undefined ? "no reason given" : pauseReasonText(status.reason)}. To go on: agent-os scheduler resume`
      : "Not paused: ready tasks start on their own.",
    ...(status.paused || status.usageLimitWait === undefined
      ? []
      : [
          `The agent reached its usage limit: tasks start again at ${DateTime.formatIso(status.usageLimitWait.triesAgainAt)}. To try now: agent-os scheduler resume`,
        ]),
    `Limit: ${status.parallel} ${status.parallel === 1 ? "attempt" : "attempts"} at a time on this device.`,
    ...(status.inFlight.length === 0
      ? ["No attempt runs now."]
      : status.inFlight.map(
          (attempt) =>
            `  ${numberTextOfTask(attempt.task, projectTasks)}  attempt ${attempt.attempt}  since ${DateTime.formatIso(attempt.since)}`,
        )),
    reviewStatusLine(status.review),
  ].join("\n")

/** Shows the scheduler status that a scheduler call for the project of this folder gives. */
const showSchedulerStatusAfter = (
  call: (
    client: DaemonClient["Service"],
    project: ProjectId,
  ) => ReturnType<DaemonClient["Service"]["schedulerStatus"]>,
) =>
  withExplain(
    Effect.gen(function* () {
      const client = yield* DaemonClient
      const project = yield* currentProject
      const status = yield* call(client, project)
      yield* Console.log(schedulerStatusText(status, yield* client.taskList(project)))
    }),
  )

const showSchedulerStatus = showSchedulerStatusAfter((client, project) =>
  client.schedulerStatus(project),
)

// agent-os scheduler status
const statusCommand = Command.make("status", {}, () => showSchedulerStatus).pipe(
  Command.withDescription("Show if tasks run, the limit, and the attempts in flight."),
)

// agent-os scheduler pause
const pause = Command.make("pause", {}, () =>
  showSchedulerStatusAfter((client, project) => client.schedulerPause(project)),
).pipe(
  Command.withDescription(
    "A safety stop: no task starts, and the attempts in flight stop and go back to ready.",
  ),
)

// agent-os scheduler resume
const resume = Command.make("resume", {}, () =>
  showSchedulerStatusAfter((client, project) => client.schedulerResume(project)),
).pipe(
  Command.withDescription(
    "Start ready tasks again after a pause, or before the usage limit resets.",
  ),
)

// agent-os scheduler: the status
export const scheduler = Command.make("scheduler", {}, () => showSchedulerStatus).pipe(
  Command.withDescription(
    "The scheduler of the project of this folder. Ready tasks start on their own; this shows, pauses and resumes it.",
  ),
  Command.withSubcommands([statusCommand, pause, resume]),
)
