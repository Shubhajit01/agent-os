import {
  type Discussion,
  FinalRequirementStatus,
  type Requirement,
  type Task,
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
  readonly currentTasks: ReadonlyArray<Task>
}

/** The groups of Home's requirement list, in the order the page shows them. */
export type RequirementGroupName = "WaitingForYou" | "OnTrack" | "Done"

export interface RequirementGroup {
  readonly name: RequirementGroupName
  readonly rows: ReadonlyArray<RequirementRow>
}

const GROUP_ORDER: ReadonlyArray<RequirementGroupName> = ["WaitingForYou", "OnTrack", "Done"]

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

/** The requirements in their groups; a group with no rows is left out. */
export const groupRequirements = (
  rows: ReadonlyArray<RequirementRow>,
): ReadonlyArray<RequirementGroup> =>
  GROUP_ORDER.map((name) => ({
    name,
    rows: rows.filter((row) => groupOfRequirement(row) === name),
  })).filter((group) => group.rows.length > 0)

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

/**
 * The line under the greeting: how many requirements wait for the user (the "waiting for you"
 * group), and how many are on track.
 */
export const homeSummary = (rows: ReadonlyArray<RequirementRow>): string => {
  const waiting = rows.filter((row) => groupOfRequirement(row) === "WaitingForYou").length
  const moving = rows.filter((row) => groupOfRequirement(row) === "OnTrack").length
  const needsYou =
    waiting === 0
      ? "Nothing needs you."
      : `${waiting} ${waiting === 1 ? "thing needs" : "things need"} you.`
  const movingText =
    moving === 0 ? "" : ` ${moving} ${moving === 1 ? "requirement is" : "requirements are"} moving.`
  return needsYou + movingText
}

/** "Good morning", "Good afternoon" or "Good evening", for an hour of the day (0 to 23). */
export const greetingForHour = (hour: number): string => {
  if (hour < 12) return "Good morning"
  if (hour < 18) return "Good afternoon"
  return "Good evening"
}
