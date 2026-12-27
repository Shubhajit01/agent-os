import { type Accessor, createSignal } from "solid-js"

/** How a tab shows its list: in one list, or in one group for each status. */
export type ListGrouping = "OneList" | "GroupedByStatus"

export interface ListGroupingChoice {
  readonly listGrouping: Accessor<ListGrouping>
  readonly showInOneList: () => void
  readonly groupByStatus: () => void
}

/**
 * Makes the `create...` function of one tab. Each tab keeps its own choice while the app is open,
 * so it is the same after a look at one item. A list starts in one list.
 */
export const defineListGroupingChoice = (): (() => ListGroupingChoice) => {
  const [listGrouping, setListGrouping] = createSignal<ListGrouping>("OneList")
  const choice: ListGroupingChoice = {
    listGrouping,
    showInOneList: () => setListGrouping("OneList"),
    groupByStatus: () => setListGrouping("GroupedByStatus"),
  }
  return () => choice
}
