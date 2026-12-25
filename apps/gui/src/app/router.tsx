import { createRouter } from "@solidjs/router"
import { ActivityPage } from "./routes/activity-page.tsx"
import { ComingSoonPage } from "./routes/coming-soon-page.tsx"
import { HomePage } from "./routes/home-page.tsx"
import { PermissionsPage } from "./routes/permissions-page.tsx"
import { RequirementPanelPage } from "./routes/requirement-panel-page.tsx"
import { RequirementsPage } from "./routes/requirements-page.tsx"
import { TaskGraphPage } from "./routes/task-graph-page.tsx"
import { TasksPage } from "./routes/tasks-page.tsx"

const comingSoon = (title: string) => () => <ComingSoonPage title={title} />

/** The screens, by address. Each one is a route in `routes/`. */
export const Router = createRouter({
  routes: [
    { path: "/", component: HomePage },
    { path: "/requirements", component: RequirementsPage },
    { path: "/requirements/:project/:requirement", component: RequirementPanelPage },
    { path: "/tasks", component: TasksPage },
    { path: "/tasks/:project/:requirement/:task?", component: TaskGraphPage },
    { path: "/permissions", component: PermissionsPage },
    { path: "/activity", component: ActivityPage },
    { path: "/settings", component: comingSoon("Settings") },
  ],
})
