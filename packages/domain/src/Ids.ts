import { Schema } from "effect"

/**
 * Every ID is a ULID with a type prefix, such as `tsk_01JDQ8X7K3M9...`.
 * ULIDs sort by time and never collide between daemons (no sequential numbers).
 * What people read is the number in `WorkNumbers.ts`.
 */
const ULID = "[0-9A-HJKMNP-TV-Z]{26}"

const prefixed = (prefix: string) =>
  Schema.String.check(Schema.isPattern(new RegExp(`^${prefix}_${ULID}$`)))

export const DeviceId = prefixed("dmn").pipe(Schema.brand("DeviceId"))
export type DeviceId = typeof DeviceId.Type

export const UserId = prefixed("usr").pipe(Schema.brand("UserId"))
export type UserId = typeof UserId.Type

export const ProjectId = prefixed("prj").pipe(Schema.brand("ProjectId"))
export type ProjectId = typeof ProjectId.Type

export const RequirementId = prefixed("req").pipe(Schema.brand("RequirementId"))
export type RequirementId = typeof RequirementId.Type

export const TaskId = prefixed("tsk").pipe(Schema.brand("TaskId"))
export type TaskId = typeof TaskId.Type

export const DiscussionId = prefixed("dsc").pipe(Schema.brand("DiscussionId"))
export type DiscussionId = typeof DiscussionId.Type

export const AgentId = prefixed("agt").pipe(Schema.brand("AgentId"))
export type AgentId = typeof AgentId.Type

export const PermissionRuleId = prefixed("prm").pipe(Schema.brand("PermissionRuleId"))
export type PermissionRuleId = typeof PermissionRuleId.Type

export const PermissionRequestId = prefixed("ask").pipe(Schema.brand("PermissionRequestId"))
export type PermissionRequestId = typeof PermissionRequestId.Type

export const AgentRunId = prefixed("run").pipe(Schema.brand("AgentRunId"))
export type AgentRunId = typeof AgentRunId.Type

export const ProjectChatMessageId = prefixed("msg").pipe(Schema.brand("ProjectChatMessageId"))
export type ProjectChatMessageId = typeof ProjectChatMessageId.Type

export const ProposalCardId = prefixed("crd").pipe(Schema.brand("ProposalCardId"))
export type ProposalCardId = typeof ProposalCardId.Type

/** The prefix of each ID kind, for the ID generator. */
export const IdPrefix = {
  device: "dmn",
  user: "usr",
  project: "prj",
  requirement: "req",
  task: "tsk",
  discussion: "dsc",
  agent: "agt",
  permissionRule: "prm",
  permissionRequest: "ask",
  agentRun: "run",
  projectChatMessage: "msg",
  proposalCard: "crd",
} as const
export type IdKind = keyof typeof IdPrefix
