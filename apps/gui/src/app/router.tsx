import { createRouter, intentPreload } from "@solidjs/router"
import { browserHistoryWithPageFades } from "@/lib/fade-between-pages.ts"
import {
  preloadActivity,
  preloadPermissions,
  preloadProjectHome,
  preloadProjectSettings,
  preloadRequirementPanel,
  preloadRequirements,
  preloadSettings,
  preloadSpending,
  preloadTaskGraph,
  preloadTasks,
} from "./preloads.ts"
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
  // A link asks for its page's data while the pointer or the focus is on it.
  preloadLinks: intentPreload(),
  routes: [
    { path: "/", component: StartPage },
    {
      path: "/projects/:project",
      component: ProjectPage,
      children: [
        { path: "/", component: ProjectHomeTab, preload: preloadProjectHome },
        { path: "/home", component: ProjectHomeTab, preload: preloadProjectHome },
        {
          path: "/home/:requirement",
          component: ProjectHomeRequirementPanelPage,
          preload: preloadRequirementPanel,
        },
        { path: "/requirements", component: ProjectRequirementsTab, preload: preloadRequirements },
        {
          path: "/requirements/:requirement",
          component: ProjectRequirementPanelPage,
          preload: preloadRequirementPanel,
        },
        { path: "/tasks", component: ProjectTasksTab, preload: preloadTasks },
        { path: "/tasks/:requirement/:task?", component: TaskGraphPage, preload: preloadTaskGraph },
        { path: "/activity", component: ProjectActivityTab, preload: preloadActivity },
        { path: "/permissions", component: ProjectPermissionsTab, preload: preloadPermissions },
        { path: "/settings", component: ProjectSettingsTab, preload: preloadProjectSettings },
      ],
    },
    { path: "/spending", component: SpendingPage, preload: preloadSpending },
    { path: "/settings", component: SettingsPage, preload: preloadSettings },
    { path: "/setup", component: SetupPage },
  ],
})
