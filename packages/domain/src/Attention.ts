import { Schema } from "effect"
import type { Change } from "./Changes.ts"

/**
 * How much a change needs the user, from most to least. The GUI routes each change by it:
 * `blocksWork` goes to Needs you and to a desktop alert, `decisionSoon` to Needs you,
 * `goodNews` to the outcomes on Home, `routine` only to Activity (docs/plans/local-gui.md).
 */
export const AttentionLevel = Schema.Literals(["blocksWork", "decisionSoon", "goodNews", "routine"])
export type AttentionLevel = typeof AttentionLevel.Type

/**
 * The attention level of each change type. A `Record`, so a new change type must pick its level.
 * A `task.done` is good news also with `no-change`: the task ended well with nothing to merge.
 */
const attentionLevelByChangeType: Record<Change["type"], AttentionLevel> = {
  "discussion.opened": "blocksWork",
  "requirement.plan.approval.asked": "blocksWork",
  "requirement.shaped": "decisionSoon",
  "task.failed": "decisionSoon",
  "requirement.locked": "goodNews",
  "task.done": "goodNews",
  "requirement.created": "routine",
  "requirement.message": "routine",
  "requirement.replaced": "routine",
  "requirement.cancelled": "routine",
  "discussion.resolved": "routine",
  "task.planned": "routine",
  "requirement.plan.approved": "routine",
  "task.edge.added": "routine",
  "task.edge.removed": "routine",
  "task.claimed": "routine",
  "task.started": "routine",
  "task.footprint.grown": "routine",
  "task.released": "routine",
  "task.verified": "routine",
  "pr.linked": "routine",
  "task.rework.needed": "routine",
  "task.discarded": "routine",
  "pr.closed": "routine",
}

/** The change types that block work: each one gets a desktop alert (`desktopAlertOfChange`). */
export const CHANGE_TYPES_THAT_BLOCK_WORK: ReadonlyArray<Change["type"]> = (
  Object.keys(attentionLevelByChangeType) as Array<Change["type"]>
).filter((type) => attentionLevelByChangeType[type] === "blocksWork")

/** The attention level of one applied change. */
export const attentionLevelOfChange = (change: Change): AttentionLevel =>
  attentionLevelByChangeType[change.type]
