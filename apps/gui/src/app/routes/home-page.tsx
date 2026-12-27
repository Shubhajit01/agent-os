import type { ProjectId, RequirementId } from "@agent-os/domain"
import { useLocation, useNavigate } from "@solidjs/router"
import { WaitingToolCallsSection } from "@/features/permissions/components/waiting-tool-calls-section.tsx"
import { HomeOverview } from "@/features/requirements/components/home-overview.tsx"
import { NewRequirementComposerBox } from "@/features/requirements/components/new-requirement-composer-box.tsx"
import { homeRequirementPanelPath } from "@/lib/screen-paths.ts"

/** The history state that opens a new requirement's panel with the first chat message. */
export interface NewRequirementOpening {
  readonly firstMessage: string
}

/** The history state that opens Home with the cursor in the box for a new requirement. */
export interface HomeOpening {
  readonly focusNewRequirementBox: boolean
  readonly projectPickedAtStart?: ProjectId
}

/** Home: what needs the user, how each requirement goes, and the box for a new requirement. */
export function HomePage() {
  const navigate = useNavigate()
  const location = useLocation<HomeOpening>()
  const openNewRequirement = (
    project: ProjectId,
    requirement: RequirementId,
    firstMessage: string,
  ) =>
    navigate(homeRequirementPanelPath(project, requirement), {
      state: { firstMessage } satisfies NewRequirementOpening,
    })
  return (
    <main class="mx-auto flex w-full max-w-215 grow flex-col gap-14 px-8 pt-20">
      <HomeOverview toolCallsThatWait={<WaitingToolCallsSection />} />
      <NewRequirementComposerBox
        openNewRequirement={openNewRequirement}
        focusAtStart={location.state?.focusNewRequirementBox === true}
        projectPickedAtStart={location.state?.projectPickedAtStart}
        onFocusedAtStart={() => navigate(location.pathname, { replace: true, state: {} })}
      />
    </main>
  )
}
