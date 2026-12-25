import {
  Tabs as UnstyledTabs,
  TabsList as UnstyledTabsList,
  TabsPanel as UnstyledTabsPanel,
  TabsTab as UnstyledTabsTab,
} from "@ui-sdk/solid/tabs"
import type { ComponentProps } from "solid-js"

/** Underlined tabs over the content that they change. */
export const Tabs = UnstyledTabs

export const TabsPanel = UnstyledTabsPanel

export function TabsList(props: Omit<ComponentProps<typeof UnstyledTabsList>, "class">) {
  return <UnstyledTabsList {...props} class="flex flex-wrap items-end gap-6 border-b border-line" />
}

export function TabsTab(props: Omit<ComponentProps<typeof UnstyledTabsTab>, "class">) {
  return (
    <UnstyledTabsTab
      {...props}
      class="focus-ring -mb-px flex h-10 items-center gap-2 border-b-2 border-transparent text-sm text-zinc-500 data-selected:border-zinc-900 data-selected:font-medium data-selected:text-zinc-900"
    />
  )
}
