import { createRouter } from "@solidjs/router"
import { createComponent } from "solid-js"
import { ComingSoonPage } from "./pages/ComingSoonPage.tsx"

const comingSoon = (title: string) => () => createComponent(ComingSoonPage, { title })

export const Router = createRouter({
  routes: [
    { path: "/", component: comingSoon("Home") },
    { path: "/requirements", component: comingSoon("Requirements") },
    { path: "/tasks", component: comingSoon("Tasks") },
    { path: "/permissions", component: comingSoon("Permissions") },
    { path: "/activity", component: comingSoon("Activity") },
    { path: "/settings", component: comingSoon("Settings") },
  ],
})
