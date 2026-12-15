import type {
  Discussion,
  DiscussionId,
  DiscussionNotFound,
  ProjectId,
  RequirementId,
  TaskId,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ChangeError } from "../state/index.ts"

/**
 * Journey step 7. An open discussion blocks the tasks it names (invariant 8).
 * People answer in Agent OS (CLI, later the GUI), not in the forge.
 */
export class Discussions extends Context.Service<
  Discussions,
  {
    readonly open: (input: {
      readonly project: ProjectId
      readonly requirement: RequirementId
      readonly question: string
      readonly blocks: ReadonlyArray<TaskId>
    }) => Effect.Effect<Discussion, ChangeError>
    readonly answer: (
      project: ProjectId,
      id: DiscussionId,
      answer: string,
    ) => Effect.Effect<Discussion, DiscussionNotFound | ChangeError>
    readonly listOpen: (project: ProjectId) => Effect.Effect<ReadonlyArray<Discussion>>
  }
>()("@agent-os/daemon/requirement/Discussions") {}
