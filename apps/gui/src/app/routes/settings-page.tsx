import { SettingsPageOverview } from "@/features/settings/components/settings-page-overview.tsx"

/** Settings: this computer, its agents, its forge, how tasks run, and the projects. */
export function SettingsPage() {
  return (
    <main class="mx-auto flex w-full max-w-220 grow flex-col gap-12 px-8 pt-16 pb-16">
      <div class="flex flex-col gap-2">
        <h1 class="text-3xl font-semibold tracking-tight">Settings</h1>
        <p class="text-base text-zinc-600">
          This computer, its agents and its forge. Rules for what agents may do are in Permissions.
        </p>
      </div>
      <SettingsPageOverview />
    </main>
  )
}
