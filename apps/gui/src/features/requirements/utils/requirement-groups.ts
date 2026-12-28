import {
  type Discussion,
  FinalRequirementStatus,
  type Requirement,
  type TaskInList,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Schema } from "effect"
import { whatHappensWithTasksNow } from "./planned-tasks.ts"
import type { RequirementPlanning } from "./requirement-planning.ts"

/** One requirement on Home, with what the page needs to show about it. */
export interface RequirementRow {
  readonly project: typeof ProjectSummary.Type
  readonly requirement: Requirement
  readonly openQuestions: ReadonlyArray<Discussion>
  /** How its plan goes; it says something only while the requirement is `locked`. */
  readonly planning: RequirementPlanning
  /** No task of the project starts until the user resumes it. */
  readonly projectIsPaused: boolean
  /** The tasks of the requirement's current version, without discarded ones. */
  readonly currentTasks: ReadonlyArray<TaskInList>
}

/** What a requirement waits for: the user, its work, or nothing more (done). */
export type RequirementGroupName = "WaitingForYou" | "OnTrack" | "Done"

const isFinal = Schema.is(FinalRequirementStatus)

/** No plan runs or is about to run: the user must start it. */
const waitsForUserToPlan = ({ requirement, planning }: RequirementRow): boolean =>
  requirement.status === "locked" &&
  (planning._tag === "NotPlanned" || planning._tag === "PlanningFailed")

/** The group a requirement is in, or `undefined` when Home does not show it (`FinalRequirementStatus`). */
export const groupOfRequirement = (row: RequirementRow): RequirementGroupName | undefined => {
  const { status } = row.requirement
  if (isFinal(status)) return undefined
  if (
    row.openQuestions.length > 0 ||
    status === "failed" ||
    status === "blocked" ||
    status === "waiting_for_approval" ||
    waitsForUserToPlan(row)
  ) {
    return "WaitingForYou"
  }
  if (status === "done") return "Done"
  return "OnTrack"
}

const planningNote = (planning: RequirementPlanning): string => {
  switch (planning._tag) {
    case "AgentPlans":
      return "The agent plans the tasks"
    case "AnotherRequirementIsPlanned":
      return "Waits for another plan to end"
    case "PlanningFailed":
      return "Planning failed"
    case "NotPlanned":
      return "Locked, has no tasks yet"
  }
}

/** The short line under a requirement's title: what it waits for or does now. */
export const requirementNote = (row: RequirementRow): string => {
  if (row.openQuestions.length > 0) return "Waits for your answer"
  switch (row.requirement.status) {
    case "draft":
      return row.requirement.structured === undefined
        ? "Draft, in a chat with the agent"
        : "Draft, ready to lock"
    case "locked":
      return planningNote(row.planning)
    case "waiting_for_approval":
      return "The plan waits for your approval"
    case "planned":
    case "failed":
      return whatHappensWithTasksNow(row.currentTasks, row.projectIsPaused)
    case "blocked":
      return "Blocked by a question"
    default:
      return "Done"
  }
}

/** How far the tasks are: "2 of 5 tasks done", or "Not planned yet". */
export const requirementProgress = (row: RequirementRow): string => {
  const tasks = row.currentTasks
  if (tasks.length === 0) return "Not planned yet"
  const done = tasks.filter((task) => task.status === "done").length
  return `${done} of ${tasks.length} tasks done`
}
