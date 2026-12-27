import type { ProjectId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Loading, Show } from "solid-js"
import { FolderWithCodeDrawing } from "@/components/empty-state-drawings.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { HOME_PATH, PROJECT_TABS, type ProjectTab, projectTabPath } from "@/lib/screen-paths.ts"
import { ButtonLink } from "@/ui/button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { TabLink, TabLinkList } from "@/ui/tab-links.tsx"
import { createProjectList } from "../api/project-list.ts"

const TAB_LABEL: Record<ProjectTab, string> = {
  requirements: "Requirements",
  tasks: "Tasks",
  activity: "Activity",
  permissions: "Permissions",
}

function ProjectHeaderLoading() {
  return (
    <LoadingPlaceholder label="Loading the project" class="flex flex-col gap-6">
      <Skeleton class="h-9 w-64" />
      <Skeleton class="h-10" />
    </LoadingPlaceholder>
  )
}

function ProjectNotFound() {
  return (
    <EmptyState
      drawing={<FolderWithCodeDrawing />}
      title="This project is not in Agent OS"
      action={
        <ButtonLink variant="outline" href={HOME_PATH}>
          Open Home
        </ButtonLink>
      }
    />
  )
}

/**
 * A project's page: its icon and name, the tabs of what it holds, and under them the open tab,
 * `children`. A project that is not in the list, such as a forgotten one, shows how to go on.
 */
export function ProjectPageFrame(props: { project: ProjectId; children: JSX.Element }) {
  const projects = createProjectList()
  const shownProject = () => projects().find((project) => project.id === props.project)
  return (
    <main class="flex min-w-0 grow flex-col">
      <Loading
        fallback={
          <div class="mx-auto w-full max-w-260 px-8 pt-12">
            <ProjectHeaderLoading />
          </div>
        }
      >
        <Show when={shownProject()} fallback={<ProjectNotFound />}>
          {(project) => (
            <>
              <div class="mx-auto flex w-full max-w-260 flex-col gap-6 px-8 pt-12">
                <div class="flex min-w-0 items-center gap-3">
                  <ProjectIcon appearance={project().appearance} size={24} />
                  <h1 class="truncate text-3xl font-semibold tracking-tight">{project().name}</h1>
                </div>
                <TabLinkList label="Project">
                  <For each={PROJECT_TABS}>
                    {(tab) => (
                      <TabLink href={projectTabPath(props.project, tab)}>{TAB_LABEL[tab]}</TabLink>
                    )}
                  </For>
                </TabLinkList>
              </div>
              {props.children}
            </>
          )}
        </Show>
      </Loading>
    </main>
  )
}
