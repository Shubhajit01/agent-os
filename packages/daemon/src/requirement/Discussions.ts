import type {
  Discussion,
  DiscussionId,
  DiscussionNotFound,
  ProjectId,
  RequirementId,
  TaskId,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { RecordError } from "../ledger/RecordError.ts"

/**
 * Journey step 7. An open discussion blocks the tasks it names (invariant 8).
 * Mirrored to the forge as an issue comment through the outbox.
 */
export class Discussions extends Context.Service<
  Discussions,
  {
    readonly open: (input: {
      readonly project: ProjectId
      readonly requirement: RequirementId
      readonly question: string
      readonly blocks: ReadonlyArray<TaskId>
    }) => Effect.Effect<Discussion, RecordError>
    readonly answer: (
      project: ProjectId,
      id: DiscussionId,
      answer: string,
    ) => Effect.Effect<Discussion, DiscussionNotFound | RecordError>
    readonly listOpen: (project: ProjectId) => Effect.Effect<ReadonlyArray<Discussion>>
  }
>()("@agent-os/daemon/requirement/Discussions") {}
