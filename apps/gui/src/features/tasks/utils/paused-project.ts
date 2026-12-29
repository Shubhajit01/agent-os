import { type PauseReason, type ProjectId, type TaskId, taskNumberText } from "@agent-os/domain"
import { SETUP_PATH } from "@/lib/screen-paths.ts"
import type { WorkNumberLinks } from "@/lib/work-number-links.ts"
import { problemInWords } from "./problem-in-words.ts"
import type { ProjectScheduler, TaskRow } from "./task-groups.ts"

/** What the user fixes before "Resume" helps, and the page for it. */
export interface PauseRepair {
  readonly label: string
  readonly href: string
}

/** A project whose work is paused: why, what still runs, and what the user does next. */
export interface PausedProject {
  readonly project: ProjectId
  readonly projectName: string
  readonly numberLinks: WorkNumberLinks
  /** "You paused it." or the error, with the task that met it. */
  readonly whyItPaused: string
  /** "An agent still works on TASK-12 and finishes it. No other task starts before you resume." */
  readonly whatHappensNow: string
  readonly repair: PauseRepair | undefined
}

const REPAIR_BY_ERROR_CODE: Readonly<Record<string, PauseRepair>> = {
  ForgeNotConnected: { label: "Connect a forge", href: SETUP_PATH },
  AgentAuthRequired: { label: "See how to sign in", href: SETUP_PATH },
  AgentNotFound: { label: "Add an agent", href: "/settings" },
}

/** What the user fixes before work can go on, when the pause is an error with a known fix. */
export const repairOfPause = (reason: PauseReason | undefined): PauseRepair | undefined =>
  reason?._tag === "PausedByError" ? REPAIR_BY_ERROR_CODE[reason.errorCode] : undefined

const numberOfTask = (rows: ReadonlyArray<TaskRow>, id: TaskId | undefined): string | undefined => {
  const row = rows.find((candidate) => candidate.task.id === id)
  return row === undefined ? undefined : taskNumberText(row.task)
}

/** "You paused it." or the error, with the task that met it. */
export const whyItPaused = (
  reason: PauseReason | undefined,
  numberOfTaskThatMetIt: (id: TaskId) => string | undefined,
): string => {
  if (reason?._tag !== "PausedByError") return "You paused it."
  const problem = problemInWords(reason.errorCode, reason.message)
  const task = reason.task === undefined ? undefined : numberOfTaskThatMetIt(reason.task)
  return task === undefined ? `An error: ${problem}` : `${task} met an error: ${problem}`
}

/** After an error, an agent at work finishes its task. A pause by the user stops every agent. */
const whatHappensNow = (
  reason: PauseReason | undefined,
  tasksAtWork: ReadonlyArray<string>,
): string => {
  const [first] = tasksAtWork
  if (first === undefined) return "No task starts before you resume."
  if (reason?._tag !== "PausedByError") {
    return "The agents stop now. No task starts before you resume."
  }
  const stillWorks =
    tasksAtWork.length === 1
      ? `An agent still works on ${first} and finishes it.`
      : `Agents still work on ${tasksAtWork.length} tasks and finish them.`
  return `${stillWorks} No other task starts before you resume.`
}

/** The paused projects, in the order of `schedulers`. */
export const pausedProjects = (
  schedulers: ReadonlyArray<ProjectScheduler>,
  rows: ReadonlyArray<TaskRow>,
): ReadonlyArray<PausedProject> =>
  schedulers
    .filter(({ status }) => status.paused)
    .map(({ project, projectName, numberLinks, status }) => ({
      project,
      projectName,
      numberLinks,
      whyItPaused: whyItPaused(status.reason, (id) => numberOfTask(rows, id)),
      whatHappensNow: whatHappensNow(
        status.reason,
        status.inFlight.map(({ task }) => numberOfTask(rows, task) ?? "a task"),
      ),
      repair: repairOfPause(status.reason),
    }))
