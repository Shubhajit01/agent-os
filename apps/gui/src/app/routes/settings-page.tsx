import { SettingsPageOverview } from "@/features/settings/components/settings-page-overview.tsx"
import { PageTop } from "@/ui/page-header.tsx"

/** Settings: this computer, its agents, its forge, how tasks run, and the projects. */
export function SettingsPage() {
  return (
    <main class="flex grow flex-col">
      <PageTop title="Settings" />
      <div class="mx-auto flex w-full max-w-220 flex-col gap-12 px-8 pt-8 pb-16">
        <SettingsPageOverview />
      </div>
    </main>
  )
}
