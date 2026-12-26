import { For } from "solid-js"
import type { SolarIconName } from "@/assets/icons/solar-icons.ts"
import { AgentOsMark } from "@/components/agent-os-mark.tsx"
import { DeviceStatusRow } from "@/features/device/components/device-status-row.tsx"
import { SidebarProjectList } from "@/features/projects/components/sidebar-project-list.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

const MAIN_PAGES: ReadonlyArray<{ path: string; label: string; icon: SolarIconName }> = [
  { path: "/", label: "Home", icon: "home" },
  { path: "/requirements", label: "Requirements", icon: "requirements" },
  { path: "/tasks", label: "Tasks", icon: "tasks" },
  { path: "/permissions", label: "Permissions", icon: "permissions" },
  { path: "/activity", label: "Activity", icon: "activity" },
  { path: "/spending", label: "Spending", icon: "spending" },
]

function SidebarLink(props: { path: string; label: string; icon: SolarIconName }) {
  return (
    <a
      href={props.path}
      class="flex min-h-9 items-center gap-3 rounded-lg px-3 text-zinc-700 hover:bg-zinc-100 aria-[current=page]:bg-zinc-100 aria-[current=page]:font-medium aria-[current=page]:text-zinc-900 [&>svg]:text-zinc-500"
    >
      <SolarIcon name={props.icon} />
      <span>{props.label}</span>
    </a>
  )
}

/** The sidebar of every screen but Setup: logo, main pages, projects, settings, and this device. */
export function AppSidebar() {
  return (
    <nav
      class="flex w-62 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line px-3 py-4"
      aria-label="Main"
    >
      <div class="mx-3 mb-3">
        <AgentOsMark size="small" />
      </div>
      <ul class="flex flex-col gap-0.5">
        <For each={MAIN_PAGES}>
          {(page) => (
            <li>
              <SidebarLink {...page} />
            </li>
          )}
        </For>
      </ul>
      <SidebarProjectList />
      <span class="grow" />
      <SidebarLink path="/settings" label="Settings" icon="settings" />
      <DeviceStatusRow />
    </nav>
  )
}
