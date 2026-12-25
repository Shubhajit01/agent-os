import { useNavigate } from "@solidjs/router"
import { RequirementsPageOverview } from "@/features/requirements/components/requirements-page-overview.tsx"
import { Button } from "@/ui/button.tsx"
import { PageHeader } from "@/ui/page-header.tsx"
import type { HomeOpening } from "./home-page.tsx"

/** Requirements: all of them, grouped by what happens next. */
export function RequirementsPage() {
  const navigate = useNavigate()
  return (
    <main class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-16 pb-12">
      <PageHeader
        title="Requirements"
        lead="What you asked for, grouped by what happens next. Open one to see its chat and its tasks."
        actions={
          <Button
            variant="primary"
            onClick={() =>
              navigate("/", { state: { focusNewRequirementBox: true } satisfies HomeOpening })
            }
          >
            <span aria-hidden="true">+</span>New requirement
          </Button>
        }
      />
      <RequirementsPageOverview />
    </main>
  )
}
