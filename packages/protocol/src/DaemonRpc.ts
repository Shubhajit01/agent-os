import {
  AgentId,
  Discussion,
  DiscussionId,
  ForgeStatus,
  ForgeUrl,
  ProjectId,
  Requirement,
  RequirementId,
  RequirementText,
  Task,
  TaskId,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/**
 * The local API of the daemon, grouped by journey step.
 * The CLI uses it now; the local GUI uses it later; Phase 2 carries it over WebRTC.
 */

/** A failure the API shows to the user. Domain errors map to it at the edge. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  code: Schema.String,
  message: Schema.String,
}) {}

// Step 1-2: install, start
export const DaemonStatus = Schema.Struct({
  version: Schema.String,
  pid: Schema.Number,
  startedAt: Schema.DateTimeUtcFromString,
  deviceId: Schema.String,
  deviceName: Schema.String,
  home: Schema.String,
})
export type DaemonStatus = typeof DaemonStatus.Type

export const ToolCheck = Schema.Struct({
  name: Schema.String,
  required: Schema.Boolean,
  path: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
})
export type ToolCheck = typeof ToolCheck.Type

/** The daemon's own API (slice 1). The server serves this group until other modules get Layers. */
export class DaemonCoreRpcs extends RpcGroup.make(
  Rpc.make("daemon.status", { success: DaemonStatus }),
  Rpc.make("daemon.shutdown"),
  Rpc.make("daemon.doctor", { success: Schema.Array(ToolCheck) }),
) {}

// Step 3: forge (slice 2)
/** Where the forge is. The token crosses the local socket as text and is `Redacted` on both ends. */
export const ForgeTarget = Schema.Union([
  Schema.TaggedStruct("Managed", {}),
  Schema.TaggedStruct("External", {
    url: ForgeUrl,
    token: Schema.RedactedFromValue(Schema.NonEmptyString),
  }),
])
export type ForgeTarget = typeof ForgeTarget.Type

/**
 * The forge API. Errors are `ApiError` with `code` = the daemon error tag
 * (`ForgeAlreadyConnected`, `ForgeNotConnected`, `DockerUnavailable`, `LocalForgeContainerError`,
 * `ForgeUnreachable`, `ForgeAuthFailed`, `ForgeConnectionStoreError`); the CLI explains each code.
 */
export class ForgeRpcs extends RpcGroup.make(
  Rpc.make("forge.setup", {
    payload: { provider: Schema.Literal("gitea"), target: ForgeTarget },
    success: ForgeStatus,
    error: ApiError,
  }),
  Rpc.make("forge.status", { success: ForgeStatus, error: ApiError }),
  /** In managed mode it also stops the Gitea container; the data is kept. */
  Rpc.make("forge.disconnect", { error: ApiError }),
) {}

// Step 4: project
export const ProjectSummary = Schema.Struct({
  id: ProjectId,
  path: Schema.String,
  forgeRepo: Schema.optionalKey(Schema.String),
})

const ProjectApi = RpcGroup.make(
  Rpc.make("project.init", {
    payload: { path: Schema.String },
    success: ProjectSummary,
    error: ApiError,
  }),
  Rpc.make("project.list", { success: Schema.Array(ProjectSummary) }),
)

// Step 5: agent
export const AgentSummary = Schema.Struct({
  id: AgentId,
  name: Schema.String,
  command: Schema.String,
  protocolVersion: Schema.optionalKey(Schema.Number),
})

const AgentApi = RpcGroup.make(
  Rpc.make("agent.add", {
    payload: { name: Schema.String, command: Schema.String, args: Schema.Array(Schema.String) },
    success: AgentSummary,
    error: ApiError,
  }),
  Rpc.make("agent.list", { success: Schema.Array(AgentSummary) }),
)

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

const RequirementApi = RpcGroup.make(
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

// Steps 8-9: plan, run, review
export const RunLogLine = Schema.Struct({
  at: Schema.DateTimeUtcFromString,
  kind: Schema.String,
  text: Schema.String,
})

const TaskApi = RpcGroup.make(
  Rpc.make("task.list", { payload: { project: ProjectId }, success: Schema.Array(Task) }),
  Rpc.make("task.logs", {
    payload: { project: ProjectId, task: TaskId },
    success: RunLogLine,
    error: ApiError,
    stream: true,
  }),
)

/**
 * The groups the daemon serves today: slice 1 core and slice 2 forge. Other groups join as
 * their modules get Layers. Server and client both use this group.
 */
export class DaemonServedRpcs extends DaemonCoreRpcs.merge(ForgeRpcs) {}

export class DaemonRpcs extends DaemonCoreRpcs.merge(
  ForgeRpcs,
  ProjectApi,
  AgentApi,
  RequirementApi,
  TaskApi,
) {}
