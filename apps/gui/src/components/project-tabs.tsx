import type { ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import type { JSX } from "@solidjs/web"
import { For } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import type { ProjectChoice, ProjectChoiceTabs } from "@/lib/project-choice.ts"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/ui/tabs.tsx"

const ALL_PROJECTS = "AllProjects"

const tabOfChoice = (choice: ProjectChoice) =>
  choice._tag === "OneProject" ? choice.project : ALL_PROJECTS

/** Tabs over a list: "All projects", then one tab for each project. The list is `children`. */
export function ProjectTabs(props: {
  projects: ReadonlyArray<typeof ProjectSummary.Type>
  tabs: ProjectChoiceTabs
  children: JSX.Element
}) {
  const showTab = (tab: ProjectId | typeof ALL_PROJECTS | null) => {
    if (tab === null || tab === ALL_PROJECTS) props.tabs.showAllProjects()
    else props.tabs.showOneProject(tab)
  }
  const shownTab = () => tabOfChoice(props.tabs.projectChoice())
  return (
    <Tabs
      class="flex grow flex-col gap-8"
      value={shownTab()}
      onValueChange={(tab) => showTab(tab as ProjectId | typeof ALL_PROJECTS | null)}
    >
      <TabsList aria-label="Project">
        <TabsTab value={ALL_PROJECTS}>All projects</TabsTab>
        <For each={props.projects} keyed={(project) => project.id}>
          {(project) => (
            <TabsTab value={project().id}>
              <ProjectIcon appearance={project().appearance} />
              {project().name}
            </TabsTab>
          )}
        </For>
      </TabsList>
      <TabsPanel value={shownTab()} class="flex grow flex-col gap-8">
        {props.children}
      </TabsPanel>
    </Tabs>
  )
}
