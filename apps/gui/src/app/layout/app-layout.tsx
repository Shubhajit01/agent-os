import type { ParentProps } from "solid-js"
import { AppSidebar } from "./app-sidebar.tsx"

/** Every screen: the sidebar on the left, the page on the right. */
export function AppLayout(props: ParentProps) {
  return (
    <div class="flex min-h-screen">
      <AppSidebar />
      {props.children}
    </div>
  )
}
