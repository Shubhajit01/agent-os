import {
  AgentEffortLimit,
  AgentModelChoice,
  Discussion,
  DiscussionAnswer,
  DiscussionId,
  ProjectId,
  Requirement,
  RequirementDetail,
  RequirementId,
  RequirementName,
  RequirementText,
  TaskId,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Steps 6 and 7: requirements and their questions (slice 5); change and cancel (slice 8).

/** The unfinished tasks that `requirement.cancel` discarded. */
export const DiscardedWork = Schema.Struct({ discarded: Schema.Array(TaskId) })
export type DiscardedWork = typeof DiscardedWork.Type

export const RequirementRpcs = RpcGroup.make(
  /**
   * `agent-os req add "<text>"`. `effortLimit` and `modelChoice` (only in the GUI): the highest
   * reasoning effort and the model the new draft starts with; none: the agent's settings.
   */
  Rpc.make("requirement.add", {
    payload: {
      project: ProjectId,
      text: RequirementText,
      effortLimit: Schema.optionalKey(AgentEffortLimit),
      modelChoice: Schema.optionalKey(AgentModelChoice),
    },
    success: Requirement,
    error: ApiError,
  }),
  /**
   * `agent-os req change <old> "<change>"`: a new draft that replaces `requirement` when it is
   * locked. The CLI then sends the text as the first chat turn. `effortLimit` and `modelChoice`
   * (only in the GUI): as for `requirement.add`.
   */
  Rpc.make("requirement.change", {
    payload: {
      project: ProjectId,
      requirement: RequirementId,
      text: RequirementText,
      effortLimit: Schema.optionalKey(AgentEffortLimit),
      modelChoice: Schema.optionalKey(AgentModelChoice),
    },
    success: Requirement,
    error: ApiError,
  }),
  /** `agent-os req cancel <id>`: discards the unfinished tasks; status `cancelled`. */
  Rpc.make("requirement.cancel", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: DiscardedWork,
    error: ApiError,
  }),
  /** Another name in lists and titles. The text, the chat and the status stay. Only in the GUI. */
  Rpc.make("requirement.rename", {
    payload: { project: ProjectId, requirement: RequirementId, name: RequirementName },
    success: Requirement,
    error: ApiError,
  }),
  /**
   * The highest reasoning effort for the requirement's chat, planning and tasks, at any status. No
   * `effortLimit`: the agent's limit again. Only in the GUI.
   */
  Rpc.make("requirement.changeEffortLimit", {
    payload: {
      project: ProjectId,
      requirement: RequirementId,
      effortLimit: Schema.optionalKey(AgentEffortLimit),
    },
    success: Requirement,
    error: ApiError,
  }),
  /**
   * The model for the requirement's chat, planning and tasks, at any status. No `modelChoice`: the
   * agent's model setting again. Only in the GUI.
   */
  Rpc.make("requirement.changeModelChoice", {
    payload: {
      project: ProjectId,
      requirement: RequirementId,
      modelChoice: Schema.optionalKey(AgentModelChoice),
    },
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
