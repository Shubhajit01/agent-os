import { Schema } from "effect"
import {
  PermissionRequestId,
  ProjectChatMessageId,
  ProposalCardId,
  RequirementId,
  TaskId,
} from "./Ids.ts"
import { AutonomyLevel, PermissionAnswer, RequestedToolCall } from "./Permission.ts"
import { ProjectCommand } from "./ProjectCommands.ts"
import { AgentWritingReply, StructuredRequirement } from "./Requirement.ts"
import { PauseReason } from "./Run.ts"
import { SettingKey } from "./Settings.ts"

// The chat with a project on its Home (docs/plans/project-chat.md). One chat for each project.

/** What the user or the agent writes in the project chat: not empty. */
export const ProjectChatText = Schema.NonEmptyString.pipe(Schema.brand("ProjectChatText"))
export type ProjectChatText = typeof ProjectChatText.Type

/**
 * A change that the agent proposes and only a click of the user makes. Agent OS builds it from its
 * own state, not from the agent's words, and the GUI writes the card's text from it. A field with
 * what the user sees on the card (such as `valueNow`) also tells when the card is out of date.
 */
export const ProposedChange = Schema.TaggedUnion({
  ChangeSetting: { key: SettingKey, valueNow: Schema.String, newValue: Schema.String },
  ChangeAutonomy: { autonomyNow: AutonomyLevel, newAutonomy: AutonomyLevel },
  /** `task` and `toolCall`: the daemon forgets a request that ended, and the card still says it. */
  AnswerPermissionRequest: {
    request: PermissionRequestId,
    task: TaskId,
    toolCall: RequestedToolCall,
    answer: PermissionAnswer,
  },
  /** `structured`: the form that the user sees and locks. */
  LockAndPlanRequirement: { requirement: RequirementId, structured: StructuredRequirement },
  ApprovePlan: { requirement: RequirementId },
  CancelRequirement: { requirement: RequirementId },
  DiscardDraft: { requirement: RequirementId },
  RetryTask: { task: TaskId },
  /** Why the work is paused now. The card never ends a pause with another reason. */
  ResumeWork: { reason: PauseReason },
  /** `command`: confirmed before, or found in the project's files. The click confirms it. */
  RunApp: { command: ProjectCommand },
})
export type ProposedChange = typeof ProposedChange.Type

/** Where a card is. All but `WaitingForUser` are final. */
export const ProposalCardStatus = Schema.TaggedUnion({
  WaitingForUser: {},
  ChangeMade: { at: Schema.DateTimeUtcFromString },
  DeclinedByUser: { at: Schema.DateTimeUtcFromString },
  /** What the card is about changed before the click. Nothing was changed by the card. */
  OutOfDate: {},
})
export type ProposalCardStatus = typeof ProposalCardStatus.Type

export const ProposalCard = Schema.Struct({
  id: ProposalCardId,
  change: ProposedChange,
  status: ProposalCardStatus,
})
export type ProposalCard = typeof ProposalCard.Type

/**
 * What the project tells the user on its own. Code makes it from a daemon event, with no agent. It
 * holds data, and the GUI has the words.
 */
export const ProjectAnnouncement = Schema.TaggedUnion({
  /** Every requirement that is not final is done, and none is a draft. */
  EveryRequirementDone: { doneRequirements: Schema.Int },
  RequirementDone: { requirement: RequirementId, mergedTasks: Schema.Int },
  TaskFailed: { task: TaskId, reason: Schema.String },
  /** Never for `PausedByUser`: the user knows. */
  WorkPaused: { reason: PauseReason },
})
export type ProjectAnnouncement = typeof ProjectAnnouncement.Type

export const ProjectChatContent = Schema.TaggedUnion({
  UserMessage: { text: ProjectChatText },
  /** The final reply only: no reasoning, no tool steps, as in the requirement chat. */
  AgentReply: { text: ProjectChatText },
  /** The agent started this draft from what the user asked. */
  DraftStarted: { requirement: RequirementId },
  /** The agent paused the work because the user asked in the chat. */
  WorkPausedFromChat: {},
  Proposal: { card: ProposalCard },
  Announcement: { announcement: ProjectAnnouncement },
})
export type ProjectChatContent = typeof ProjectChatContent.Type

/** One entry of a project's chat. */
export const ProjectChatMessage = Schema.Struct({
  id: ProjectChatMessageId,
  content: ProjectChatContent,
  at: Schema.DateTimeUtcFromString,
})
export type ProjectChatMessage = typeof ProjectChatMessage.Type

/** One page of the chat, oldest first. `olderMessagesBefore`: ask for the page before this one. */
export const ProjectChatPage = Schema.Struct({
  messages: Schema.Array(ProjectChatMessage),
  olderMessagesBefore: Schema.optionalKey(ProjectChatMessageId),
})
export type ProjectChatPage = typeof ProjectChatPage.Type

/** What the chat does with the user's last message. */
export const ProjectChatReplyState = Schema.Union([
  /** The last message has its reply, or there is no message yet. */
  Schema.TaggedStruct("WaitingForUserMessage", {}),
  /** The text is empty while the agent reads or calls tools. */
  AgentWritingReply,
  /**
   * The last message has no reply, and none runs. `errorCode`: the tag of the agent's error, such as
   * `AgentAuthRequired`, `StoppedByUser`, or `DaemonStopped` when the daemon ended during the reply.
   */
  Schema.TaggedStruct("ReplyDidNotFinish", {
    errorCode: Schema.String,
    message: Schema.String,
    /** When the agent's usage limit ends, if the agent says it. */
    tryAgainAfter: Schema.optionalKey(Schema.DateTimeUtcFromString),
  }),
])
export type ProjectChatReplyState = typeof ProjectChatReplyState.Type
