import { SetupPageOverview } from "@/features/setup/components/setup-page-overview.tsx"
import { PageHeader } from "@/ui/page-header.tsx"

/** Setup: the steps after the home folder, once, in order. */
export function SetupPage() {
  return (
    <main class="mx-auto flex w-full max-w-160 grow flex-col gap-10 px-8 pt-20 pb-16">
      <PageHeader
        title="Set up this computer"
        lead="A few steps, once. Each step keeps its result, so you can stop and come back."
      />
      <SetupPageOverview />
    </main>
  )
}
