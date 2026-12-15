import type { ProjectId, RequirementId, RequirementNotFound } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ChangeError } from "../state/index.ts"

/**
 * Journey step 10. For a revised requirement: apply `task.discarded` to each unfinished task of
 * the old subtree, in one transaction, BEFORE the new subtree is planned (invariant 7), then
 * plan again. Branches, commits and PRs stay; the discarded rows keep their refs.
 */
export class ChangeManager extends Context.Service<
  ChangeManager,
  {
    readonly replaceSubtree: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<{ readonly discarded: number }, RequirementNotFound | ChangeError>
  }
>()("@agent-os/daemon/planning/ChangeManager") {}
