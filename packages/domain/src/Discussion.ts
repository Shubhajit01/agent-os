import { Schema } from "effect"
import { DiscussionId, RequirementId, TaskId } from "./Ids.ts"

/** A person's answer to a discussion: not empty. */
export const DiscussionAnswer = Schema.NonEmptyString.pipe(Schema.brand("DiscussionAnswer"))
export type DiscussionAnswer = typeof DiscussionAnswer.Type

/** A question the Core asks instead of a guess (ADR-5). It blocks the tasks it names. */
export const Discussion = Schema.Struct({
  id: DiscussionId,
  requirementId: RequirementId,
  question: Schema.NonEmptyString,
  blocks: Schema.Array(TaskId),
  status: Schema.Literals(["open", "resolved"]),
  answer: Schema.optionalKey(Schema.String),
})
export type Discussion = typeof Discussion.Type
