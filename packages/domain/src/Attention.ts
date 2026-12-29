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
const attentionLevelByChangeType = {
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
  "requirement.discarded": "routine",
  "requirement.renamed": "routine",
  "requirement.effortLimit.changed": "routine",
  "requirement.modelChoice.changed": "routine",
  "discussion.resolved": "routine",
  "task.planned": "routine",
  "requirement.plan.approved": "routine",
  "task.edge.added": "routine",
  "task.edge.removed": "routine",
  "task.claimed": "routine",
  "task.started": "routine",
  "task.footprint.grown": "routine",
  "task.attempt.failed": "routine",
  "task.released": "routine",
  "task.verified": "routine",
  "pr.linked": "routine",
  "task.rework.needed": "routine",
  "task.retried": "routine",
  "task.discarded": "routine",
  "pr.closed": "routine",
} as const satisfies Record<Change["type"], AttentionLevel>

/** The change types that block work. Each one must have a desktop alert (`desktopAlertOfChange`). */
export type ChangeTypeThatBlocksWork = {
  [Type in Change["type"]]: (typeof attentionLevelByChangeType)[Type] extends "blocksWork"
    ? Type
    : never
}[Change["type"]]

/** A change of a type that blocks work. */
export type ChangeThatBlocksWork = Extract<Change, { readonly type: ChangeTypeThatBlocksWork }>

/** True when the change blocks work. */
export const changeBlocksWork = (change: Change): change is ChangeThatBlocksWork =>
  attentionLevelByChangeType[change.type] === "blocksWork"

/** The attention level of one applied change. */
export const attentionLevelOfChange = (change: Change): AttentionLevel =>
  attentionLevelByChangeType[change.type]
