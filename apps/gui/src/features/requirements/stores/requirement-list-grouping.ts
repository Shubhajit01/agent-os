import { type Accessor, createSignal } from "solid-js"

/** How a project's Requirements tab shows the requirements: in one list, or in one group for each state. */
export type RequirementListGrouping = "OneList" | "GroupedByState"

const [requirementListGrouping, setRequirementListGrouping] =
  createSignal<RequirementListGrouping>("OneList")

/** The user's choice stays while the app is open, so it is the same after a look at one requirement. */
export const createRequirementListGrouping = (): {
  readonly requirementListGrouping: Accessor<RequirementListGrouping>
  readonly showInOneList: () => void
  readonly groupByState: () => void
} => ({
  requirementListGrouping,
  showInOneList: () => setRequirementListGrouping("OneList"),
  groupByState: () => setRequirementListGrouping("GroupedByState"),
})
