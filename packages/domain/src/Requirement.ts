import { Schema } from "effect"
import { RequirementId } from "./Ids.ts"
import { AgentEffortLimit, AgentModelChoice } from "./ModelRouting.ts"
import { RequirementNumber } from "./WorkNumbers.ts"

/** Free text from the user (ADR-3: free text in). */
export const RequirementText = Schema.NonEmptyString.pipe(Schema.brand("RequirementText"))
export type RequirementText = typeof RequirementText.Type

/**
 * What the user calls a requirement in lists and titles. Only a label: agents never see it, and the
 * text, the chat and the structured form stay as they are. So it can change at any status.
 */
export const RequirementName = Schema.Trimmed.check(Schema.isNonEmpty()).pipe(
  Schema.brand("RequirementName"),
)
export type RequirementName = typeof RequirementName.Type

/**
 * Always 1 now: a locked requirement never changes; a change is a new requirement
 * (docs/requirements.md). The column goes in a later cleanup with the task columns.
 */
export const RequirementVersion = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).pipe(
  Schema.brand("RequirementVersion"),
)
export type RequirementVersion = typeof RequirementVersion.Type

/**
 * What the chat agent says when the whole requirement is one small change. It lets the requirement
 * become its only task with no planning agent (`onlyTaskOfSmallWork`). `files` is plain text, not
 * `RepoPath`: a bad path must not make the agent's reply fail; the requirement is then planned as usual.
 */
export const SmallWork = Schema.Struct({
  taskTitle: Schema.String,
  files: Schema.Array(Schema.String),
})
export type SmallWork = typeof SmallWork.Type

/**
 * The structured form of a requirement (ADR-3: structured inside). The agent writes it during
 * refinement; each new one replaces the last. Locked with the requirement.
 * DRAFT: the fields will change after the decomposition evals.
 */
export const StructuredRequirement = Schema.Struct({
  goal: Schema.String,
  acceptanceCriteria: Schema.Array(Schema.String),
  constraints: Schema.Array(Schema.String),
  outOfScope: Schema.Array(Schema.String),
  /** Part of the form, so a new form never keeps the small work of an older one. */
  smallWork: Schema.optionalKey(SmallWork),
})
export type StructuredRequirement = typeof StructuredRequirement.Type

export const RequirementStatus = Schema.Literals([
  "draft", // in refinement: the user chats with an agent; it can change
  "blocked", // a discussion is open (ADR-5). Nothing opens one now: discuss is deferred
  "locked", // the user locked it: text and structured form never change again
  "waiting_for_approval", // planned at Careful: no task starts until the user approves the plan
  "planned", // has a task subtree for its current version
  "done", // every task of the current subtree is done
  "failed", // a task of the current subtree failed (at once, also while others run)
  "replaced", // a newer requirement replaced it (`req change`); its unfinished tasks are discarded
  "cancelled", // the user cancelled it (`req cancel`); its unfinished tasks are discarded
  "discarded", // the user discarded the draft; it was never locked
])
export type RequirementStatus = typeof RequirementStatus.Type

/**
 * The statuses a requirement can be replaced or cancelled from (slice 8, C6). Not `draft`: chat
 * more instead. `waiting_for_approval`: this is how the user turns a plan down. Not `done`: add a new requirement. Not a final one.
 */
export const ReplaceableRequirementStatus = RequirementStatus.pick([
  "locked",
  "waiting_for_approval",
  "planned",
  "failed",
  "blocked",
])
export type ReplaceableRequirementStatus = typeof ReplaceableRequirementStatus.Type

/** A requirement in one of these statuses never leaves it. The lists of the GUI do not show it. */
export const FinalRequirementStatus = RequirementStatus.pick(["replaced", "cancelled", "discarded"])
export type FinalRequirementStatus = typeof FinalRequirementStatus.Type

/** One row of the `requirements` table. */
export const Requirement = Schema.Struct({
  id: RequirementId,
  number: RequirementNumber,
  version: RequirementVersion,
  text: RequirementText,
  /** Not set until the user renames the requirement. Read `requirementDisplayName`. */
  name: Schema.optionalKey(RequirementName),
  status: RequirementStatus,
  /** The latest structured form from the refinement chat. Required to lock. */
  structured: Schema.optionalKey(StructuredRequirement),
  lockedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
  /** The older requirement that this one replaces when it is locked (`req change`). */
  replaces: Schema.optionalKey(RequirementId),
  /** The newer requirement that replaced this one. Set with the status `replaced`. */
  replacedBy: Schema.optionalKey(RequirementId),
  /** The highest reasoning effort for its chat, planning and tasks. Not set: the agent's limit. */
  effortLimit: Schema.optionalKey(AgentEffortLimit),
  /** The model for its chat, planning and tasks. Not set: the agent's model setting. */
  modelChoice: Schema.optionalKey(AgentModelChoice),
})
export type Requirement = typeof Requirement.Type

/** What people see as the requirement's name: the name the user gave it, else the first line of its text. */
export const requirementDisplayName = (requirement: Pick<Requirement, "name" | "text">): string =>
  requirement.name ?? (requirement.text.trim().split("\n")[0] as string)

/** Who wrote a message of the refinement chat. */
export const RequirementMessageRole = Schema.Literals(["user", "agent"])
export type RequirementMessageRole = typeof RequirementMessageRole.Type

/** The text of one chat message: not empty. */
export const RequirementMessageText = Schema.NonEmptyString.pipe(
  Schema.brand("RequirementMessageText"),
)
export type RequirementMessageText = typeof RequirementMessageText.Type

/**
 * One message of a requirement's refinement chat (`requirement_messages` table). Only the
 * user's messages and the agent's final replies: no reasoning, no tool steps (owner,
 * 2026-12-16). The stored messages let a draft resume at any time.
 */
export const RequirementMessage = Schema.Struct({
  /** 1, 2, 3, ... in the chat of one requirement. */
  seq: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  role: RequirementMessageRole,
  text: RequirementMessageText,
  at: Schema.DateTimeUtcFromString,
})
export type RequirementMessage = typeof RequirementMessage.Type

/**
 * The answer of one refinement turn. It is also the `outputSchema` of the agent's prompt: the
 * agent replies to the user, and gives the whole structured form when it is new or changed. With
 * none, the requirement keeps the form that it has, if any.
 */
export const RefinementTurn = Schema.Struct({
  reply: RequirementMessageText,
  structured: Schema.optionalKey(StructuredRequirement),
})
export type RefinementTurn = typeof RefinementTurn.Type

/** The agent's reply so far: the whole text, not only the new part. */
export const AgentWritingReply = Schema.TaggedStruct("AgentWritingReply", {
  textSoFar: Schema.String,
})

/** The turn ended: the reply and the structured form. The last item of the stream. */
export const ChatTurnFinished = Schema.TaggedStruct("ChatTurnFinished", { turn: RefinementTurn })

export const ChatTurnUpdate = Schema.Union([AgentWritingReply, ChatTurnFinished])
export type ChatTurnUpdate = typeof ChatTurnUpdate.Type
