import { Schema } from "effect"

/**
 * Every ID is a ULID with a type prefix, such as `tsk_01JDQ8X7K3M9...`.
 * ULIDs sort by time and never collide between daemons (no sequential numbers).
 */
const ULID = "[0-9A-HJKMNP-TV-Z]{26}"

const prefixed = (prefix: string) =>
  Schema.String.check(Schema.isPattern(new RegExp(`^${prefix}_${ULID}$`)))

/** A bare ULID, used for event IDs (the file name of an event). */
export const EventId = Schema.String.check(Schema.isPattern(new RegExp(`^${ULID}$`))).pipe(
  Schema.brand("EventId"),
)
export type EventId = typeof EventId.Type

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

export const AttemptId = prefixed("att").pipe(Schema.brand("AttemptId"))
export type AttemptId = typeof AttemptId.Type

export const KeyId = prefixed("k").pipe(Schema.brand("KeyId"))
export type KeyId = typeof KeyId.Type

export const AgentId = prefixed("agt").pipe(Schema.brand("AgentId"))
export type AgentId = typeof AgentId.Type

/** The prefix of each ID kind, for the ID generator. */
export const IdPrefix = {
  device: "dmn",
  user: "usr",
  project: "prj",
  requirement: "req",
  task: "tsk",
  discussion: "dsc",
  attempt: "att",
  key: "k",
  agent: "agt",
} as const
export type IdKind = keyof typeof IdPrefix
