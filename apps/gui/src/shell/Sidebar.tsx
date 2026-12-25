import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { createMemo, For, Loading } from "solid-js"
import type { DaemonClient } from "../connection/DaemonConnection.ts"
import { ProjectIconDrawing, SolarIcon } from "../icons/SolarIcon.tsx"
import type { SolarIconName } from "../icons/solarIcons.ts"

const MAIN_PAGES: ReadonlyArray<{ path: string; label: string; icon: SolarIconName }> = [
  { path: "/", label: "Home", icon: "home" },
  { path: "/requirements", label: "Requirements", icon: "requirements" },
  { path: "/tasks", label: "Tasks", icon: "tasks" },
  { path: "/permissions", label: "Permissions", icon: "permissions" },
  { path: "/activity", label: "Activity", icon: "activity" },
]

function ProjectRow(props: { project: typeof ProjectSummary.Type }) {
  return (
    <li class="sidebar-project" data-color={props.project.appearance?.color ?? "orange"}>
      <ProjectIconDrawing icon={props.project.appearance?.icon ?? "programming"} />
      <span>{props.project.name}</span>
    </li>
  )
}

export function Sidebar(props: { daemon: DaemonClient }) {
  const projects = createMemo(() => Effect.runPromise(props.daemon["project.list"]()))
  const daemonStatus = createMemo(() => Effect.runPromise(props.daemon["daemon.status"]()))
  return (
    <nav class="sidebar" aria-label="Main">
      <span class="sidebar-logo" role="img" aria-label="Agent OS">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />
        </svg>
      </span>
      <ul class="sidebar-pages">
        <For each={MAIN_PAGES}>
          {(page) => (
            <li>
              <a href={page.path} class="sidebar-link">
                <SolarIcon name={page.icon} />
                <span>{page.label}</span>
              </a>
            </li>
          )}
        </For>
      </ul>
      <h2 class="sidebar-heading">Projects</h2>
      <Loading fallback={<p class="sidebar-quiet">Loading projects</p>}>
        <ul class="sidebar-projects">
          <For each={projects()} keyed={(project) => project.id}>
            {(project) => <ProjectRow project={project()} />}
          </For>
        </ul>
      </Loading>
      <span class="sidebar-space" />
      <a href="/settings" class="sidebar-link">
        <SolarIcon name="settings" />
        <span>Settings</span>
      </a>
      <Loading fallback={<p class="sidebar-quiet">Connecting</p>}>
        <p class="sidebar-device">
          <SolarIcon name="laptop" />
          <span>{daemonStatus().deviceName}</span>
          <span class="status-dot" role="img" aria-label="Daemon running" />
        </p>
      </Loading>
    </nav>
  )
}
