import {
  Discussion,
  DiscussionId,
  ProjectId,
  Requirement,
  RequirementId,
  RequirementText,
  Task,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Steps 6-7, 10: requirements and discussions
export const TaskSummary = Schema.Struct({
  task: Task,
  issue: Schema.optionalKey(Schema.Int),
  pr: Schema.optionalKey(Schema.Int),
})

/** What `agent-os req show` prints: one requirement with its tasks and open questions. */
export const RequirementDetail = Schema.Struct({
  requirement: Requirement,
  progress: Schema.Struct({ done: Schema.Int, total: Schema.Int }),
  openDiscussions: Schema.Array(Discussion),
  tasks: Schema.Array(TaskSummary),
})
export type RequirementDetail = typeof RequirementDetail.Type

export const RequirementRpcs = RpcGroup.make(
  Rpc.make("requirement.add", {
    payload: { project: ProjectId, text: RequirementText },
    success: Requirement,
    error: ApiError,
  }),
  Rpc.make("requirement.revise", {
    payload: { project: ProjectId, requirement: RequirementId, text: RequirementText },
    success: Requirement,
    error: ApiError,
  }),
  Rpc.make("requirement.list", {
    payload: { project: ProjectId },
    success: Schema.Array(Requirement),
  }),
  Rpc.make("requirement.get", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: RequirementDetail,
    error: ApiError,
  }),
  Rpc.make("discussion.list", {
    payload: { project: ProjectId },
    success: Schema.Array(Discussion),
  }),
  Rpc.make("discussion.answer", {
    payload: { project: ProjectId, discussion: DiscussionId, answer: Schema.String },
    success: Discussion,
    error: ApiError,
  }),
)
