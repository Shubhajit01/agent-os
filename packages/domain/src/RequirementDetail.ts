import { Schema } from "effect"
import { Discussion } from "./Discussion.ts"
import { Requirement } from "./Requirement.ts"
import { Task } from "./Task.ts"

/** What `agent-os req show` prints: one requirement, its open questions and its tasks. */
export const RequirementDetail = Schema.Struct({
  requirement: Requirement,
  /** The open discussions about this requirement. */
  openDiscussions: Schema.Array(Discussion),
  /** The current version's tasks, without discarded ones. A task carries its PR link. */
  tasks: Schema.Array(Task),
  /** `done` of `total` tasks above. */
  progress: Schema.Struct({ done: Schema.Int, total: Schema.Int }),
})
export type RequirementDetail = typeof RequirementDetail.Type
