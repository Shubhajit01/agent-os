import type {
  AttentionLevel,
  DiscussionId,
  HistoryEntry,
  ProjectId,
  RequirementId,
  TaskId,
} from "@agent-os/domain"
import { projectRequirementPanelPath, taskGraphPath } from "@/lib/screen-paths.ts"

/** The names a sentence needs, with their numbers; an unknown ID stays as it is. */
export interface ProjectNames {
  readonly project: ProjectId
  /** `REQ-3` */
  readonly requirementNumber: (requirement: RequirementId) => string
  /** `REQ-3 Export tasks as CSV` */
  readonly requirementNumberAndName: (requirement: RequirementId) => string
  /** `TASK-12 Add the export API` */
  readonly taskNumberAndTitle: (task: TaskId) => string
  readonly requirementOfTask: (task: TaskId) => RequirementId | undefined
  readonly requirementOfDiscussion: (discussion: DiscussionId) => RequirementId | undefined
}

/** One history entry in words, and where a click goes. */
export interface HistorySentence {
  readonly title: string
  readonly detail?: string
  readonly link?: string
}

/** The label on the right of a row: what the change asks of the user. Nothing for routine. */
export const ATTENTION_LABEL: Readonly<Record<AttentionLevel, string | undefined>> = {
  blocksWork: "Needs you",
  decisionSoon: "Decide soon",
  goodNews: "Good news",
  routine: undefined,
}

/**
 * Changes Activity leaves out: each chat message and each edge of a plan are on the
 * requirement panel and the graph, and would bury the rest.
 */
export const isShownInActivity = (entry: HistoryEntry): boolean =>
  entry.change.type !== "requirement.message" && entry.change.type !== "task.edge.added"

const panelOf = (names: ProjectNames, requirement: RequirementId) =>
  projectRequirementPanelPath(names.project, requirement)

const taskPath = (names: ProjectNames, task: TaskId) => {
  const requirement = names.requirementOfTask(task)
  return requirement === undefined ? undefined : taskGraphPath(names.project, requirement, task)
}

/** The sentence of one history entry. Each change type has its own words. */
export const sentenceOfHistoryEntry = (
  entry: HistoryEntry,
  names: ProjectNames,
): HistorySentence => {
  const change = entry.change
  switch (change.type) {
    case "requirement.created":
      return {
        title: `New requirement ${names.requirementNumber(change.payload.requirement)}: ${change.payload.text}`,
        detail:
          change.payload.replaces === undefined
            ? "A draft, in a chat with the agent"
            : `Changes ${names.requirementNumberAndName(change.payload.replaces)}`,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.message":
      return {
        title: `Chat message on ${names.requirementNumberAndName(change.payload.requirement)}`,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.shaped":
      return {
        title: `The agent wrote the form of ${names.requirementNumberAndName(change.payload.requirement)}`,
        detail: change.payload.structured.goal,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.locked":
      return {
        title: `${names.requirementNumberAndName(change.payload.requirement)} was locked`,
        detail: "It can be planned now",
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.replaced":
      return {
        title: `${names.requirementNumberAndName(change.payload.requirement)} was replaced`,
        detail: `By ${names.requirementNumberAndName(change.payload.by)}`,
        link: panelOf(names, change.payload.by),
      }
    case "requirement.cancelled":
      return {
        title: `${names.requirementNumberAndName(change.payload.requirement)} was cancelled`,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.discarded":
      return {
        title: `The draft ${names.requirementNumberAndName(change.payload.requirement)} was discarded`,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.renamed":
      return {
        title: `${names.requirementNumber(change.payload.requirement)} was renamed to ${change.payload.name}`,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.effortLimit.changed":
      return {
        title: `The highest reasoning effort of ${names.requirementNumberAndName(change.payload.requirement)} was changed`,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.modelChoice.changed":
      return {
        title: `The model of ${names.requirementNumberAndName(change.payload.requirement)} was changed`,
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.plan.approval.asked":
      return {
        title: `The plan of ${names.requirementNumberAndName(change.payload.requirement)} waits for your approval`,
        detail: "No task starts before you approve",
        link: panelOf(names, change.payload.requirement),
      }
    case "requirement.plan.approved":
      return {
        title: `The plan of ${names.requirementNumberAndName(change.payload.requirement)} was approved`,
        link: panelOf(names, change.payload.requirement),
      }
    case "discussion.opened":
      return {
        title: `The agent asked a question on ${names.requirementNumberAndName(change.payload.requirement)}`,
        detail: change.payload.question,
        link: panelOf(names, change.payload.requirement),
      }
    case "discussion.resolved": {
      const requirement = names.requirementOfDiscussion(change.payload.discussion)
      return {
        title: "A question was answered",
        detail: change.payload.answer,
        ...(requirement === undefined ? {} : { link: panelOf(names, requirement) }),
      }
    }
    default:
      return sentenceOfTaskChange(change, names)
  }
}

/** The changes about tasks and their edges: every change that is not about a requirement or a question. */
type TaskChange = Exclude<
  HistoryEntry["change"],
  { type: `requirement.${string}` | `discussion.${string}` }
>

const withLink = (link: string | undefined) => (link === undefined ? {} : { link })

const sentenceOfTaskChange = (change: TaskChange, names: ProjectNames): HistorySentence => {
  switch (change.type) {
    case "task.planned":
      return {
        title: `${names.taskNumberAndTitle(change.payload.task)} was planned`,
        detail: names.requirementNumberAndName(change.payload.requirement),
        link: taskGraphPath(names.project, change.payload.requirement, change.payload.task),
      }
    case "task.edge.added":
      return {
        title: `${names.taskNumberAndTitle(change.payload.from)} waits for ${names.taskNumberAndTitle(change.payload.to)}`,
        ...withLink(taskPath(names, change.payload.from)),
      }
    case "task.edge.removed":
      return {
        title: `${names.taskNumberAndTitle(change.payload.from)} no longer waits for ${names.taskNumberAndTitle(change.payload.to)}`,
        ...withLink(taskPath(names, change.payload.from)),
      }
    default: {
      const task = change.payload.task
      const title = names.taskNumberAndTitle(task)
      const link = withLink(taskPath(names, task))
      switch (change.type) {
        case "task.claimed":
          return { title: `${title} was claimed`, ...link }
        case "task.started":
          return { title: `${title} started, attempt ${change.payload.attempt}`, ...link }
        case "task.footprint.grown":
          return {
            title: `${title} writes more files`,
            detail: change.payload.paths.join(", "),
            ...link,
          }
        case "task.attempt.failed":
          return {
            title: `${title} had a failed attempt`,
            detail: change.payload.note,
            ...link,
          }
        case "task.released":
          return {
            title: `${title} went back to planned`,
            ...(change.payload.note === undefined ? {} : { detail: change.payload.note }),
            ...link,
          }
        case "task.verified":
          return {
            title: `${title} is ready for a pull request`,
            detail: change.payload.pullRequest.title,
            ...link,
          }
        case "pr.linked":
          return { title: `${title} opened PR #${change.payload.pr}`, ...link }
        case "task.done":
          return change.payload.result.kind === "merged"
            ? { title: `${title} merged`, ...link }
            : {
                title: `${title} is done with no change`,
                detail: change.payload.result.note,
                ...link,
              }
        case "task.failed":
          return { title: `${title} failed`, detail: change.payload.note, ...link }
        case "task.retried":
          return { title: `${title} is tried again`, ...link }
        case "task.rework.needed":
          return {
            title: `${title} goes back to the agent`,
            detail: change.payload.details,
            ...link,
          }
        case "task.discarded":
          return { title: `${title} was discarded`, ...link }
        case "pr.closed":
          return { title: `The PR of ${title} was closed`, ...link }
      }
    }
  }
}
