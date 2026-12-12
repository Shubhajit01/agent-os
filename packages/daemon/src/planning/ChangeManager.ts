import type { ProjectId, RequirementId, RequirementNotFound } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { RecordError } from "../ledger/RecordError.ts"

/**
 * Journey step 10. For a revised requirement: freeze the unfinished subtree, record what it
 * did (`subtree.discarded`) BEFORE the new subtree is planned (invariant 7), then plan again.
 */
export class ChangeManager extends Context.Service<
  ChangeManager,
  {
    readonly replaceSubtree: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<{ readonly discarded: number }, RequirementNotFound | RecordError>
  }
>()("@agent-os/daemon/planning/ChangeManager") {}
