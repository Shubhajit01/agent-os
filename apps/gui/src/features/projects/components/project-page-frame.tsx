import type { ProjectId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Loading, Show } from "solid-js"
import { FolderWithCodeDrawing } from "@/components/empty-state-drawings.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { createProjectList } from "@/lib/project-list.ts"
import { PROJECT_TABS, type ProjectTab, projectTabPath, START_PATH } from "@/lib/screen-paths.ts"
import { ButtonLink } from "@/ui/button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { PageTop } from "@/ui/page-header.tsx"
import { TabLink, TabLinkList } from "@/ui/tab-links.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"

const TAB_LABEL: Record<ProjectTab, string> = {
  home: "Home",
  requirements: "Requirements",
  tasks: "Tasks",
  activity: "Activity",
  permissions: "Permissions",
  settings: "Settings",
}

function ProjectTabs(props: { project: ProjectId }) {
  return (
    <TabLinkList label="Project">
      <For each={PROJECT_TABS}>
        {(tab) => <TabLink href={projectTabPath(props.project, tab)}>{TAB_LABEL[tab]}</TabLink>}
      </For>
    </TabLinkList>
  )
}

/** The tabs need no answer of the daemon, so they show from the start. */
function ProjectWithoutItsName(props: { project: ProjectId }) {
  return (
    <>
      <PageTop title={undefined} tabs={<ProjectTabs project={props.project} />} />
      <WaitingForContent label="Loading the project" />
    </>
  )
}

function ProjectNotFound() {
  return (
    <EmptyState
      drawing={<FolderWithCodeDrawing />}
      title="This project is not in Agent OS"
      action={
        <ButtonLink variant="outline" href={START_PATH}>
          Open another project
        </ButtonLink>
      }
    />
  )
}

/**
 * A project's page: its icon and name, the tabs of what it holds, and under them the open tab,
 * `children`. A project that is not in the list, such as a forgotten one, shows how to go on.
 */
export function ProjectPageFrame(props: {
  project: ProjectId
  /** Controls at the right of the project's name. */
  actions?: JSX.Element
  children: JSX.Element
}) {
  const projects = createProjectList()
  const shownProject = () => projects().find((project) => project.id === props.project)
  return (
    <main class="flex min-w-0 grow flex-col">
      <Loading fallback={<ProjectWithoutItsName project={props.project} />}>
        <Show when={shownProject()} fallback={<ProjectNotFound />}>
          {(project) => (
            <>
              <PageTop
                title={project().name}
                icon={<ProjectIcon appearance={project().appearance} size={24} />}
                tabs={<ProjectTabs project={props.project} />}
                actions={props.actions}
              />
              {props.children}
            </>
          )}
        </Show>
      </Loading>
    </main>
  )
}
