import { Schema } from "effect"

/** The agent still writes the last reply. One reply for each project at a time. */
export class AgentStillWritesReply extends Schema.TaggedError<AgentStillWritesReply>()(
  "AgentStillWritesReply",
  { project: Schema.String },
) {}

/** The last message has its reply already. */
export class NoMessageWithoutReply extends Schema.TaggedError<NoMessageWithoutReply>()(
  "NoMessageWithoutReply",
  { project: Schema.String },
) {}

/** No card with this ID, or its project is forgotten. */
export class ProposalCardNotFound extends Schema.TaggedError<ProposalCardNotFound>()(
  "ProposalCardNotFound",
  { card: Schema.String },
) {}

/** The user answered the card before, or its subject changed. Nothing was changed now. */
export class ProposalCardNotWaiting extends Schema.TaggedError<ProposalCardNotWaiting>()(
  "ProposalCardNotWaiting",
  { card: Schema.String, status: Schema.String },
) {}

/** The click was right, but the change failed. The card still waits, so the user can try again. */
export class ProposedChangeFailed extends Schema.TaggedError<ProposedChangeFailed>()(
  "ProposedChangeFailed",
  { card: Schema.String, errorCode: Schema.String, reason: Schema.String },
) {}
