import {
  type ProjectId,
  type Requirement,
  requirementDisplayName,
  requirementNumberText,
  type Task,
  taskNumberText,
} from "@agent-os/domain"
import { projectRequirementPanelPath, taskGraphPath } from "./screen-paths.ts"

/** Where the number of a requirement or a task leads, and what it is called. */
export interface WorkNumberLink {
  readonly href: string
  readonly name: string
}

/** The links of one project's numbers, by number text: `REQ-3`, `TASK-12`. */
export type WorkNumberLinks = ReadonlyMap<string, WorkNumberLink>

export const workNumberLinksOf = (
  project: ProjectId,
  work: { readonly requirements?: ReadonlyArray<Requirement>; readonly tasks: ReadonlyArray<Task> },
): WorkNumberLinks =>
  new Map([
    ...(work.requirements ?? []).map(
      (requirement) =>
        [
          requirementNumberText(requirement),
          {
            href: projectRequirementPanelPath(project, requirement.id),
            name: requirementDisplayName(requirement),
          },
        ] as const,
    ),
    ...work.tasks.map(
      (task) =>
        [
          taskNumberText(task),
          { href: taskGraphPath(project, task.requirementId, task.id), name: task.spec.title },
        ] as const,
    ),
  ])

/** `REQ-3 Export tasks as CSV` */
export const requirementNumberAndName = (requirement: Requirement): string =>
  `${requirementNumberText(requirement)} ${requirementDisplayName(requirement)}`

/** `TASK-12 Add the export API` */
export const taskNumberAndTitle = (task: Task): string =>
  `${taskNumberText(task)} ${task.spec.title}`

/** A piece of a text: a number that has a link, or the words between two of them. */
export interface TextPiece {
  readonly text: string
  readonly link?: WorkNumberLink
}

const NUMBER_IN_TEXT = /\b((?:REQ|TASK)-\d+)\b/

/** `text` cut at the numbers that `links` knows. A number it does not know stays plain text. */
export const cutTextAtNumbers = (text: string, links: WorkNumberLinks): ReadonlyArray<TextPiece> =>
  text
    .split(NUMBER_IN_TEXT)
    .filter((piece) => piece !== "")
    .map((piece) => {
      const link = links.get(piece)
      return link === undefined ? { text: piece } : { text: piece, link }
    })
