import { type Accessor, createSignal } from "solid-js"

/** What the Usage page shows: what the agents used, or what is left of each plan. */
export type UsageView = "Tokens" | "Limits"

export interface UsageViewChoice {
  readonly view: Accessor<UsageView>
  readonly showView: (view: UsageView) => void
}

export function createUsageViewChoice(): UsageViewChoice {
  const [view, setView] = createSignal<UsageView>("Tokens")
  return { view, showView: (next) => setView(next) }
}
