import { createRouter } from "@solidjs/router"
import { browserHistoryWithPageFades } from "@/lib/fade-between-pages.ts"
import { ActivityPage } from "./routes/activity-page.tsx"
import { HomePage } from "./routes/home-page.tsx"
import { PermissionsPage } from "./routes/permissions-page.tsx"
import { RequirementPanelPage } from "./routes/requirement-panel-page.tsx"
import { RequirementsPage } from "./routes/requirements-page.tsx"
import { SettingsPage } from "./routes/settings-page.tsx"
import { SetupPage } from "./routes/setup-page.tsx"
import { SpendingPage } from "./routes/spending-page.tsx"
import { TaskGraphPage } from "./routes/task-graph-page.tsx"
import { TasksPage } from "./routes/tasks-page.tsx"

/** The screens, by address. Each one is a route in `routes/`. */
export const Router = createRouter({
  history: browserHistoryWithPageFades(),
  // The router turns this off when it gets a `history`.
  scrollRestoration: true,
  routes: [
    { path: "/", component: HomePage },
    { path: "/requirements", component: RequirementsPage },
    { path: "/requirements/:project/:requirement", component: RequirementPanelPage },
    { path: "/tasks", component: TasksPage },
    { path: "/tasks/:project/:requirement/:task?", component: TaskGraphPage },
    { path: "/permissions", component: PermissionsPage },
    { path: "/activity", component: ActivityPage },
    { path: "/spending", component: SpendingPage },
    { path: "/settings", component: SettingsPage },
    { path: "/setup", component: SetupPage },
  ],
})
