import type { ProjectId, RequirementId } from "@agent-os/domain"
import { useLocation, useNavigate, useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { RequirementPanel } from "@/features/requirements/components/requirement-panel.tsx"
import { HomePage, type NewRequirementOpening } from "./home-page.tsx"

/** A requirement's panel, over Home. Close goes back to Home. */
export function RequirementPanelPage() {
  const params = useParams<{ project: string; requirement: string }>()
  const location = useLocation<NewRequirementOpening>()
  const navigate = useNavigate()
  const goHome = () => navigate("/")
  return (
    <>
      <HomePage />
      <div class="fixed inset-0 bg-zinc-900/20" aria-hidden="true" onClick={goHome} />
      <Show when={`${params.project}/${params.requirement}`} keyed>
        <RequirementPanel
          project={params.project as ProjectId}
          requirement={params.requirement as RequirementId}
          firstMessage={location.state?.firstMessage}
          onFirstMessageSent={() => navigate(location.pathname, { replace: true, state: {} })}
          onClose={goHome}
        />
      </Show>
    </>
  )
}
