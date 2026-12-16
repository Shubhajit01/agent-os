import type {
  Discussion,
  DiscussionAnswer,
  DiscussionId,
  DiscussionNotFound,
  ProjectId,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ChangeError, StateError } from "../state/index.ts"

/**
 * Questions about requirements. Journey step 7 (`agent-os discuss`, `discuss answer`).
 * Use case over `ProjectStateStore`. People answer in Agent OS (CLI, later the GUI), not in the
 * forge. Only the compile step opens a discussion (`discussion.opened`, a later part of
 * slice 5); people never open one. An open discussion blocks the tasks it names (invariant 8)
 * and keeps its requirement `blocked`. Flows: docs/slice5-requirements.md.
 */
export class Discussions extends Context.Service<
  Discussions,
  {
    /** ProjectStateStore.openDiscussions: the open questions of the project, oldest first. */
    readonly listOpen: (project: ProjectId) => Effect.Effect<ReadonlyArray<Discussion>, StateError>
    /**
     * ProjectStateStore.openDiscussions (not open: `DiscussionNotFound`), then
     * ProjectStateStore.apply discussion.resolved. Returns the resolved discussion.
     * The requirement leaves `blocked` when no other discussion about it is open.
     */
    readonly answer: (
      project: ProjectId,
      id: DiscussionId,
      answer: DiscussionAnswer,
    ) => Effect.Effect<Discussion, DiscussionNotFound | ChangeError>
  }
>()("@agent-os/daemon/requirement/Discussions") {}
