import type {
  AgentEffortLimit,
  AgentModelChoice,
  Change,
  DaemonLogLevel,
  PauseReason,
  PlanningProgress,
  RequirementId,
  SchedulerStatus,
  TaskId,
  UsageLimitWait,
} from "@agent-os/domain"
import { DateTime } from "effect"

/** What the log says about one event of a project. */
export interface EventLogLine {
  readonly level: DaemonLogLevel
  readonly message: string
  readonly details?: string
}

/** The names a log line needs, such as `Task "Add login" (tsk_01…)`. */
export interface NamesForLog {
  readonly requirement: (requirement: RequirementId) => string
  readonly task: (task: TaskId) => string
}

/** The one requirement or task whose name the log line of the change needs. */
export const subjectOfChange = (
  change: Change,
): { readonly requirement?: RequirementId; readonly task?: TaskId } => {
  if ("requirement" in change.payload) return { requirement: change.payload.requirement }
  if ("task" in change.payload) return { task: change.payload.task }
  return {}
}

const effortLimitWords = (limit: AgentEffortLimit | undefined): string => {
  if (limit === undefined) return "the agent's limit"
  switch (limit._tag) {
    case "NoLimit":
      return "no limit"
    case "UpTo":
      return limit.effort
  }
}

const modelChoiceWords = (choice: AgentModelChoice | undefined): string => {
  if (choice === undefined) return "the agent's model setting"
  switch (choice._tag) {
    case "Auto":
      return "Auto"
    case "AgentsOwnChoice":
      return "the agent's own choice"
    case "OneModel":
      return choice.model
  }
}

const info = (message: string, details?: string): EventLogLine => ({
  level: "Info",
  message,
  ...(details === undefined ? {} : { details }),
})

/**
 * The log line of one change. None for a chat message, the form that the agent writes after each one,
 * and the edges of a plan: they would bury the rest.
 */
export const logLineOfChange = (change: Change, names: NamesForLog): EventLogLine | undefined => {
  switch (change.type) {
    case "requirement.message":
    case "requirement.shaped":
    case "task.edge.added":
    case "task.edge.removed":
      return undefined
    case "requirement.created":
      return info(`${names.requirement(change.payload.requirement)} was added`)
    case "requirement.locked":
      return info(`${names.requirement(change.payload.requirement)} was locked`)
    case "requirement.replaced":
      return info(
        `${names.requirement(change.payload.requirement)} was replaced by ${change.payload.by}`,
      )
    case "requirement.cancelled":
      return info(`${names.requirement(change.payload.requirement)} was cancelled`)
    case "requirement.discarded":
      return info(`${names.requirement(change.payload.requirement)} was discarded`)
    case "requirement.renamed":
      return info(
        `The requirement ${change.payload.requirement} was renamed to "${change.payload.name}"`,
      )
    case "requirement.effortLimit.changed":
      return info(
        `The highest reasoning effort of ${names.requirement(change.payload.requirement)} is now ${effortLimitWords(change.payload.effortLimit)}`,
      )
    case "requirement.modelChoice.changed":
      return info(
        `The model of ${names.requirement(change.payload.requirement)} is now ${modelChoiceWords(change.payload.modelChoice)}`,
      )
    case "requirement.plan.approval.asked":
      return info(`The plan of ${names.requirement(change.payload.requirement)} waits for approval`)
    case "requirement.plan.approved":
      return info(`The plan of ${names.requirement(change.payload.requirement)} was approved`)
    case "discussion.opened":
      return info(
        `The agent asked a question on ${names.requirement(change.payload.requirement)}`,
        change.payload.question,
      )
    case "discussion.resolved":
      return info(`The question ${change.payload.discussion} was answered`)
    case "task.planned":
      return info(`Task "${change.payload.spec.title}" (${change.payload.task}) was planned`)
    case "task.claimed":
      return info(`${names.task(change.payload.task)} was claimed by this computer`)
    case "task.started":
      return info(`${names.task(change.payload.task)} started, attempt ${change.payload.attempt}`)
    case "task.footprint.grown":
      return info(
        `${names.task(change.payload.task)} writes more files`,
        change.payload.paths.join("\n"),
      )
    case "task.attempt.failed":
      return info(`The attempt of ${names.task(change.payload.task)} failed`, change.payload.note)
    case "task.released":
      return info(`${names.task(change.payload.task)} went back to planned`, change.payload.note)
    case "task.verified":
      return info(`${names.task(change.payload.task)} is ready for a pull request`)
    case "pr.linked":
      return info(
        `${names.task(change.payload.task)} has pull request #${change.payload.pr}`,
        change.payload.url,
      )
    case "task.done":
      return change.payload.result.kind === "merged"
        ? info(`${names.task(change.payload.task)} was merged`)
        : info(
            `${names.task(change.payload.task)} is done with no change`,
            change.payload.result.note,
          )
    case "task.failed":
      return {
        level: "Error",
        message: `${names.task(change.payload.task)} failed`,
        details: change.payload.note,
      }
    case "task.retried":
      return info(`${names.task(change.payload.task)} is tried again`)
    case "task.rework.needed":
      return {
        level: "Warning",
        message: `${names.task(change.payload.task)} goes back to the agent`,
        details: change.payload.details,
      }
    case "task.discarded":
      return info(`${names.task(change.payload.task)} was discarded`)
    case "pr.closed":
      return info(`The pull request of ${names.task(change.payload.task)} was closed`)
  }
}

/** The log line of a plan that failed. The other steps of a plan have lines of their own changes. */
export const logLineOfPlanningProgress = (
  progress: PlanningProgress,
  requirementName: string,
): EventLogLine | undefined =>
  progress._tag === "PlanningFailed"
    ? {
        level: "Error",
        message: `Planning of ${requirementName} failed`,
        details: `${progress.errorCode}: ${progress.message}`,
      }
    : undefined

const sameReason = (one: PauseReason | undefined, other: PauseReason | undefined) =>
  JSON.stringify(one) === JSON.stringify(other)

const logLineOfUsageLimitWait = (
  before: UsageLimitWait | undefined,
  now: UsageLimitWait | undefined,
): EventLogLine | undefined => {
  if (now === undefined) return before && info("Work goes on after the usage limit")
  if (before !== undefined && DateTime.Equivalence(before.triesAgainAt, now.triesAgainAt)) {
    return undefined
  }
  return {
    level: "Warning",
    message: "The agent reached its usage limit",
    details: `Tasks start again at ${DateTime.formatIso(now.triesAgainAt)}`,
  }
}

/**
 * The log line of a new scheduler status, compared with the last one: the work of the project paused,
 * met a usage limit, or went on. None when neither changed. A project starts as not paused.
 */
export const logLineOfSchedulerStatus = (
  before: SchedulerStatus | undefined,
  now: SchedulerStatus,
): EventLogLine | undefined => {
  const wasPaused = before?.paused ?? false
  if (!now.paused) {
    if (wasPaused) return info("Work goes on")
    return logLineOfUsageLimitWait(before?.usageLimitWait, now.usageLimitWait)
  }
  if (wasPaused && sameReason(before?.reason, now.reason)) return undefined
  return now.reason?._tag === "PausedByError"
    ? {
        level: "Error",
        message: "Work paused because of an error",
        details: `${now.reason.errorCode}: ${now.reason.message}`,
      }
    : info("Work was paused by the user")
}
