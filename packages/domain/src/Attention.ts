import { Schema } from "effect"
import type { Change } from "./Changes.ts"

/**
 * How much a change needs the user, from most to least. The GUI routes each change by it:
 * `blocksWork` goes to Needs you and to a desktop alert, `decisionSoon` to Needs you,
 * `goodNews` to the outcomes on Home, `routine` only to Activity (docs/plans/local-gui.md).
 */
export const AttentionLevel = Schema.Literals(["blocksWork", "decisionSoon", "goodNews", "routine"])
export type AttentionLevel = typeof AttentionLevel.Type

/** The attention level of one applied change. */
export const attentionLevelOfChange = (change: Change): AttentionLevel => {
  switch (change.type) {
    case "discussion.opened":
      return "blocksWork"
    case "requirement.shaped":
    case "task.failed":
      return "decisionSoon"
    case "task.done":
    case "requirement.locked":
      return "goodNews"
    default:
      return "routine"
  }
}
