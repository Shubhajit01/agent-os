import type { SolarIconName } from "@/assets/icons/solar-icons.ts"
import { AgentOsMarkWithName } from "@/components/agent-os-mark.tsx"
import { DeviceStatusRow } from "@/features/device/components/device-status-row.tsx"
import { HowItWorksSidebarRow } from "@/features/guide/components/how-it-works-sidebar-row.tsx"
import { SidebarProjectList } from "@/features/projects/components/sidebar-project-list.tsx"
import { SETTINGS_PATH, USAGE_PATH } from "@/lib/screen-paths.ts"
import { PAGE_TOP_ROW_HEIGHT } from "@/ui/page-header.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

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

/**
 * The sidebar of every screen but Setup: the logo with the name, in a row as high as the page's top
 * so that the two line up, the projects, then what is about all
 * projects and this computer: how Agent OS works, usage, settings, and this device.
 */
export function AppSidebar() {
  return (
    <nav
      class="flex w-62 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line px-3 pb-4"
      aria-label="Main"
    >
      <div class={["flex shrink-0 items-center px-3", PAGE_TOP_ROW_HEIGHT]}>
        <AgentOsMarkWithName />
      </div>
      <SidebarProjectList />
      <span class="grow" />
      <ul aria-label="All projects" class="flex flex-col gap-0.5">
        <li>
          <HowItWorksSidebarRow />
        </li>
        <li>
          <SidebarLink path={USAGE_PATH} label="Usage" icon="spending" />
        </li>
        <li>
          <SidebarLink path={SETTINGS_PATH} label="Settings" icon="settings" />
        </li>
      </ul>
      <DeviceStatusRow />
    </nav>
  )
}
