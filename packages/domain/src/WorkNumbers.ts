import { Schema } from "effect"

/**
 * What people call a requirement or a task: `REQ-3`, `TASK-12`. The store gives the number when it
 * adds the row: 1, 2, 3, ... in each project, one count for requirements and one for tasks. A number
 * never changes and is never used again. The ID stays the key in the code, the tables and the
 * branch names.
 */
const WorkNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

export const RequirementNumber = WorkNumber.pipe(Schema.brand("RequirementNumber"))
export type RequirementNumber = typeof RequirementNumber.Type

export const TaskNumber = WorkNumber.pipe(Schema.brand("TaskNumber"))
export type TaskNumber = typeof TaskNumber.Type

const REQUIREMENT_PREFIX = "REQ"
const TASK_PREFIX = "TASK"

/** `REQ-3` */
export const requirementNumberText = (requirement: { readonly number: RequirementNumber }) =>
  `${REQUIREMENT_PREFIX}-${requirement.number}`

/** `TASK-12` */
export const taskNumberText = (task: { readonly number: TaskNumber }) =>
  `${TASK_PREFIX}-${task.number}`

const WORK_NUMBER_IN_TEXT = new RegExp(`\\b((?:${REQUIREMENT_PREFIX}|${TASK_PREFIX})-[1-9]\\d*)\\b`)

/** `text` in pieces: each number such as `TASK-12` is a piece of its own, and so are the words between. */
export const splitTextAtWorkNumbers = (text: string): ReadonlyArray<string> =>
  text.split(WORK_NUMBER_IN_TEXT).filter((piece) => piece !== "")

const numberAfterPrefix = (prefix: string, text: string): number | undefined => {
  const [, digits] = new RegExp(`^${prefix}-([1-9]\\d*)$`, "i").exec(text.trim()) ?? []
  return digits === undefined ? undefined : Number(digits)
}

/** The number in `REQ-3` or `req-3`; `undefined` when the text is no requirement number. */
export const requirementNumberFromText = (text: string) =>
  numberAfterPrefix(REQUIREMENT_PREFIX, text) as RequirementNumber | undefined

/** The number in `TASK-12` or `task-12`; `undefined` when the text is no task number. */
export const taskNumberFromText = (text: string) =>
  numberAfterPrefix(TASK_PREFIX, text) as TaskNumber | undefined
