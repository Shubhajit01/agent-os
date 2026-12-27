import { createRouter } from "@solidjs/router"
import { browserHistoryWithPageFades } from "@/lib/fade-between-pages.ts"
import { ProjectActivityTab } from "./routes/project-activity-tab.tsx"
import { ProjectHomeTab } from "./routes/project-home-tab.tsx"
import { ProjectPage } from "./routes/project-page.tsx"
import { ProjectPermissionsTab } from "./routes/project-permissions-tab.tsx"
import { ProjectRequirementsTab } from "./routes/project-requirements-tab.tsx"
import { ProjectSettingsTab } from "./routes/project-settings-tab.tsx"
import { ProjectTasksTab } from "./routes/project-tasks-tab.tsx"
import {
  ProjectHomeRequirementPanelPage,
  ProjectRequirementPanelPage,
} from "./routes/requirement-panel-page.tsx"
import { SettingsPage } from "./routes/settings-page.tsx"
import { SetupPage } from "./routes/setup-page.tsx"
import { SpendingPage } from "./routes/spending-page.tsx"
import { StartPage } from "./routes/start-page.tsx"
import { TaskGraphPage } from "./routes/task-graph-page.tsx"

/** The screens, by address. Each one is a route in `routes/`. A project's tabs are its children. */
export const Router = createRouter({
  history: browserHistoryWithPageFades(),
  // The router turns this off when it gets a `history`.
  scrollRestoration: true,
  routes: [
    { path: "/", component: StartPage },
    {
      path: "/projects/:project",
      component: ProjectPage,
      children: [
        { path: "/", component: ProjectHomeTab },
        { path: "/home", component: ProjectHomeTab },
        { path: "/home/:requirement", component: ProjectHomeRequirementPanelPage },
        { path: "/requirements", component: ProjectRequirementsTab },
        { path: "/requirements/:requirement", component: ProjectRequirementPanelPage },
        { path: "/tasks", component: ProjectTasksTab },
        { path: "/tasks/:requirement/:task?", component: TaskGraphPage },
        { path: "/activity", component: ProjectActivityTab },
        { path: "/permissions", component: ProjectPermissionsTab },
        { path: "/settings", component: ProjectSettingsTab },
      ],
    },
    { path: "/spending", component: SpendingPage },
    { path: "/settings", component: SettingsPage },
    { path: "/setup", component: SetupPage },
  ],
})
