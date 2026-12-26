import type { PauseReason, ProjectId, TaskId } from "@agent-os/domain"
import { SETUP_PATH } from "@/lib/screen-paths.ts"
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
  /** "You paused it." or the error, with the task that met it. */
  readonly whyItPaused: string
  /** "An agent still works on “Login form” and finishes it. No other task starts before you resume." */
  readonly whatHappensNow: string
  readonly repair: PauseRepair | undefined
}

const REPAIR_BY_ERROR_CODE: Readonly<Record<string, PauseRepair>> = {
  ForgeNotConnected: { label: "Connect a forge", href: SETUP_PATH },
  AgentAuthRequired: { label: "Sign in", href: SETUP_PATH },
  AgentNotFound: { label: "Add an agent", href: "/settings" },
}

const titleOfTask = (rows: ReadonlyArray<TaskRow>, id: TaskId | undefined): string | undefined =>
  rows.find((row) => row.task.id === id)?.task.spec.title

const whyItPaused = (reason: PauseReason | undefined, rows: ReadonlyArray<TaskRow>): string => {
  if (reason?._tag !== "PausedByError") return "You paused it."
  const problem = problemInWords(reason.errorCode, reason.message)
  const task = titleOfTask(rows, reason.task)
  return task === undefined ? `An error: ${problem}` : `“${task}” met an error: ${problem}`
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
      ? `An agent still works on “${first}” and finishes it.`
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
    .map(({ project, projectName, status }) => ({
      project,
      projectName,
      whyItPaused: whyItPaused(status.reason, rows),
      whatHappensNow: whatHappensNow(
        status.reason,
        status.inFlight.map(({ task }) => titleOfTask(rows, task) ?? "a task"),
      ),
      repair:
        status.reason?._tag === "PausedByError"
          ? REPAIR_BY_ERROR_CODE[status.reason.errorCode]
          : undefined,
    }))
