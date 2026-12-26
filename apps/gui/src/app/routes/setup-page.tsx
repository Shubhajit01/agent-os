import { AgentOsMark } from "@/components/agent-os-mark.tsx"
import { SetupPageOverview } from "@/features/setup/components/setup-page-overview.tsx"

/** Setup, like the install wizard of a desktop app: one page, one button, then the first project. */
export function SetupPage() {
  return (
    <main class="mx-auto flex w-full max-w-160 grow flex-col gap-8 px-8 pt-20 pb-8">
      <AgentOsMark size="large" />
      <SetupPageOverview />
    </main>
  )
}
