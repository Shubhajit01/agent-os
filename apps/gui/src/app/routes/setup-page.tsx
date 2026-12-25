import { SetupPageOverview } from "@/features/setup/components/setup-page-overview.tsx"

/** Setup: the steps after the home folder, once, in order. */
export function SetupPage() {
  return (
    <main class="mx-auto flex w-full max-w-160 grow flex-col gap-10 px-8 pt-20 pb-16">
      <div class="flex flex-col gap-2">
        <h1 class="text-3xl font-semibold tracking-tight">Set up this computer</h1>
        <p class="text-base text-zinc-600">
          A few steps, once. Each step keeps its result, so you can stop and come back.
        </p>
      </div>
      <SetupPageOverview />
    </main>
  )
}
