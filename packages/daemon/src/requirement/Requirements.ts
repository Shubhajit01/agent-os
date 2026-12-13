import type {
  ProjectId,
  Requirement,
  RequirementId,
  RequirementNotFound,
  RequirementText,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { RecordError } from "../ledger/RecordError.ts"

/**
 * Journey steps 6 and 10. `add` records `requirement.created`; `revise` records
 * `requirement.revised`, then the Change flow discards the unfinished subtree (ADR-4).
 * Compile and plan run after, in the background.
 */
export class Requirements extends Context.Service<
  Requirements,
  {
    readonly add: (
      project: ProjectId,
      text: RequirementText,
    ) => Effect.Effect<Requirement, RecordError>
    readonly revise: (
      project: ProjectId,
      id: RequirementId,
      text: RequirementText,
    ) => Effect.Effect<Requirement, RequirementNotFound | RecordError>
    readonly list: (project: ProjectId) => Effect.Effect<ReadonlyArray<Requirement>>
  }
>()("@agent-os/daemon/requirement/Requirements") {}
