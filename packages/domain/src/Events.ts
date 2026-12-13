import { Schema } from "effect"
import { Actor } from "./Actor.ts"
import {
  AttemptId,
  DeviceId,
  DiscussionId,
  EventId,
  KeyId,
  ProjectId,
  RequirementId,
  TaskId,
} from "./Ids.ts"
import { CompiledRequirement, RequirementText, RequirementVersion } from "./Requirement.ts"
import { TaskSpec } from "./Task.ts"

/**
 * The durable state is a set of signed events, one file per event (design doc, ADR-9b).
 * Each event type has one schema: it gives the runtime check, the TS type and the JSON Schema.
 * Payloads are a first cut; they change with the ACP traces and the evals.
 */

const Base64 = Schema.String.pipe(Schema.brand("Base64"))

const ForgeRef = Schema.Struct({
  provider: Schema.Literals(["gitea", "github"]),
  repo: Schema.String,
})

/** Finished work kept when a subtree is discarded (invariant 7). */
export const DiscardedWork = Schema.Struct({
  task: TaskId,
  commits: Schema.Array(Schema.String),
  files: Schema.Array(Schema.String),
  prs: Schema.Array(Schema.Int),
})

const def = <const T extends string, P extends Schema.Struct.Fields>(type: T, payload: P) =>
  Schema.Struct({ type: Schema.Literal(type), payload: Schema.Struct(payload) })

/** The closed set of event kinds. A delete is always an explicit event (ADR-9c). */
export const EventBody = Schema.Union([
  // Requirement
  def("requirement.created", { requirement: RequirementId, text: RequirementText }),
  def("requirement.revised", {
    requirement: RequirementId,
    version: RequirementVersion,
    text: RequirementText,
  }),
  def("requirement.compiled", { compiled: CompiledRequirement }),
  // Discussion
  def("discussion.opened", {
    discussion: DiscussionId,
    requirement: RequirementId,
    question: Schema.NonEmptyString,
    blocks: Schema.Array(TaskId),
  }),
  def("discussion.resolved", { discussion: DiscussionId, answer: Schema.String }),
  // Planning
  def("task.planned", {
    task: TaskId,
    requirement: RequirementId,
    version: RequirementVersion,
    parent: Schema.optionalKey(TaskId),
    dependsOn: Schema.Array(TaskId),
    spec: TaskSpec,
  }),
  def("task.edge.added", { from: TaskId, to: TaskId }),
  // Execution
  def("task.claimed", {
    task: TaskId,
    attempt: Schema.Int,
    attemptId: AttemptId,
    holder: DeviceId,
    leaseUntil: Schema.DateTimeUtcFromString,
  }),
  def("task.released", { task: TaskId, attemptId: AttemptId, reason: Schema.String }),
  def("attempt.started", { task: TaskId, attemptId: AttemptId, branch: Schema.String }),
  def("attempt.abandoned", { task: TaskId, attemptId: AttemptId, reason: Schema.String }),
  def("task.pr.opened", { task: TaskId, attemptId: AttemptId, pr: Schema.Int }),
  // Result
  def("task.verified", { task: TaskId, attemptId: AttemptId }),
  def("task.done", {
    task: TaskId,
    result: Schema.Union([
      Schema.Struct({ kind: Schema.Literal("merged"), pr: Schema.Int, commit: Schema.String }),
      Schema.Struct({ kind: Schema.Literal("no-change"), reason: Schema.String }),
    ]),
  }),
  def("task.failed", { task: TaskId, attemptId: AttemptId, reason: Schema.String }),
  // Change
  def("subtree.discarded", {
    requirement: RequirementId,
    version: RequirementVersion,
    root: TaskId,
    tasks: Schema.Array(TaskId),
    work: Schema.Array(DiscardedWork),
  }),
  // Forge
  def("forge.linked", {
    task: TaskId,
    forge: ForgeRef,
    issue: Schema.Int,
    branch: Schema.String,
  }),
  // Keys
  def("key.added", { keyId: KeyId, publicKey: Base64 }),
  def("key.rotated", { oldKeyId: KeyId, newKeyId: KeyId, publicKey: Base64 }),
])
export type EventBody = typeof EventBody.Type
export type EventType = EventBody["type"]

/** Envelope fields shared by every event. `sig` is added by the Signer. */
export const EventHeader = Schema.Struct({
  v: Schema.Literal(1),
  id: EventId,
  project: ProjectId,
  occurredAt: Schema.DateTimeUtcFromString,
  actor: Actor,
  subject: Schema.String,
  correlationId: Schema.optionalKey(Schema.String),
  causationId: Schema.optionalKey(EventId),
  idempotencyKey: Schema.String,
})

export const UnsignedEvent = Schema.Struct({ ...EventHeader.fields, body: EventBody })
export type UnsignedEvent = typeof UnsignedEvent.Type

export const Signature = Schema.Struct({
  alg: Schema.Literal("ed25519"),
  keyId: KeyId,
  value: Base64,
})
export type Signature = typeof Signature.Type

/** The signature covers the event without `sig`, as RFC 8785 canonical JSON. */
export const SignedEvent = Schema.Struct({ ...UnsignedEvent.fields, sig: Signature })
export type SignedEvent = typeof SignedEvent.Type

/** `refs/agent-os/state:manifest.json`. */
export const Manifest = Schema.Struct({
  v: Schema.Literal(1),
  project: ProjectId,
  forge: Schema.optionalKey(ForgeRef),
  trustedKeys: Schema.Array(Schema.Struct({ keyId: KeyId, publicKey: Base64 })),
})
export type Manifest = typeof Manifest.Type
