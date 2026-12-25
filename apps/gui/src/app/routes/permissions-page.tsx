import { PermissionsPageOverview } from "@/features/permissions/components/permissions-page-overview.tsx"
import { WaitingToolCallsSection } from "@/features/permissions/components/waiting-tool-calls-section.tsx"

/** Permissions: the tool calls that wait, then each project's level and rules. */
export function PermissionsPage() {
  return (
    <main class="mx-auto flex w-full max-w-215 grow flex-col gap-8 px-8 pt-16 pb-10">
      <WaitingToolCallsSection />
      <PermissionsPageOverview />
    </main>
  )
}
