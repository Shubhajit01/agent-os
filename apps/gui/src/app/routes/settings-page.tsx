import { SettingsPageOverview } from "@/features/settings/components/settings-page-overview.tsx"
import { PageHeader } from "@/ui/page-header.tsx"

/** Settings: this computer, its agents, its forge, how tasks run, and the projects. */
export function SettingsPage() {
  return (
    <main class="mx-auto flex w-full max-w-220 grow flex-col gap-12 px-8 pt-16 pb-16">
      <PageHeader
        title="Settings"
        lead="This computer, its agents and its forge. Rules for what agents may do are in Permissions."
      />
      <SettingsPageOverview />
    </main>
  )
}
