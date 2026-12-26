import { PageBesideColorPanel, WHAT_AGENT_OS_DOES } from "@/components/page-beside-color-panel.tsx"
import { SetupPageOverview } from "@/features/setup/components/setup-page-overview.tsx"

/** Setup, like the install wizard of a desktop app: one page, one button, then the first project. */
export function SetupPage() {
  return (
    <PageBesideColorPanel message={WHAT_AGENT_OS_DOES} contentPlace="top">
      <SetupPageOverview />
    </PageBesideColorPanel>
  )
}
