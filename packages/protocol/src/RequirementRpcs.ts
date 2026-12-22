import {
  Discussion,
  DiscussionAnswer,
  DiscussionId,
  ProjectId,
  Requirement,
  RequirementDetail,
  RequirementId,
  RequirementText,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Steps 6 and 7: requirements and their questions (slice 5). `requirement.change` and
// `requirement.cancel` come with slice 8 (`ChangeManager`).

export const RequirementRpcs = RpcGroup.make(
  /** `agent-os req add "<text>"`. */
  Rpc.make("requirement.add", {
    payload: { project: ProjectId, text: RequirementText },
    success: Requirement,
    error: ApiError,
  }),
  /** `agent-os req list`. */
  Rpc.make("requirement.list", {
    payload: { project: ProjectId },
    success: Schema.Array(Requirement),
    error: ApiError,
  }),
  /** `agent-os req show <id>`. */
  Rpc.make("requirement.get", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: RequirementDetail,
    error: ApiError,
  }),
  /** `agent-os discuss`: the open questions. */
  Rpc.make("discussion.list", {
    payload: { project: ProjectId },
    success: Schema.Array(Discussion),
    error: ApiError,
  }),
  /** `agent-os discuss answer <id> "<text>"`. */
  Rpc.make("discussion.answer", {
    payload: { project: ProjectId, discussion: DiscussionId, answer: DiscussionAnswer },
    success: Discussion,
    error: ApiError,
  }),
)
