import { useNavigate } from "@solidjs/router"
import { RequirementsPageOverview } from "@/features/requirements/components/requirements-page-overview.tsx"
import type { HomeOpening } from "./home-page.tsx"

/** Requirements: all of them, grouped by what happens next. */
export function RequirementsPage() {
  const navigate = useNavigate()
  return (
    <main class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-16 pb-12">
      <div class="flex flex-wrap items-end gap-4">
        <div class="flex flex-col gap-2">
          <h1 class="text-3xl font-semibold tracking-tight">Requirements</h1>
          <p class="text-base text-zinc-600">
            What you asked for, grouped by what happens next. Open one to see its chat and its
            tasks.
          </p>
        </div>
        <span class="grow" />
        <button
          type="button"
          class="flex h-8 items-center gap-2 rounded-lg bg-zinc-900 px-3 text-sm font-medium whitespace-nowrap text-white"
          onClick={() =>
            navigate("/", { state: { focusNewRequirementBox: true } satisfies HomeOpening })
          }
        >
          <span aria-hidden="true">+</span>New requirement
        </button>
      </div>
      <RequirementsPageOverview />
    </main>
  )
}
