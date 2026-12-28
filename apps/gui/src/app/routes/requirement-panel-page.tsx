import type { ProjectId, RequirementId } from "@agent-os/domain"
import { useLocation, useNavigate, useParams } from "@solidjs/router"
import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"
import { RequirementPanel } from "@/features/requirements/components/requirement-panel.tsx"
import {
  projectHomeRequirementPanelPath,
  projectRequirementPanelPath,
  projectTabPath,
} from "@/lib/screen-paths.ts"
import { type NewRequirementOpening, ProjectHomeTab } from "./project-home-tab.tsx"
import { ProjectRequirementsTab } from "./project-requirements-tab.tsx"

/** A requirement's panel over `pageUnder`. Close goes to `closePath`, the page under it. */
function RequirementPanelOverPage(props: {
  pageUnder: JSX.Element
  closePath: (project: ProjectId) => string
  panelPath: (project: ProjectId, requirement: RequirementId) => string
}) {
  const params = useParams<{ project: string; requirement: string }>()
  const location = useLocation<NewRequirementOpening>()
  const navigate = useNavigate()
  const project = () => params.project as ProjectId
  return (
    <>
      {props.pageUnder}
      <Show when={params.requirement && `${params.project}/${params.requirement}`} keyed>
        <RequirementPanel
          project={project()}
          requirement={params.requirement as RequirementId}
          firstMessage={location.state?.firstMessage}
          onFirstMessageSent={() => navigate(location.pathname, { replace: true, state: {} })}
          openRequirement={(requirement, firstMessage) =>
            navigate(props.panelPath(project(), requirement), {
              state: { firstMessage } satisfies NewRequirementOpening,
            })
          }
          onClose={() => navigate(props.closePath(project()))}
        />
      </Show>
    </>
  )
}

/** A requirement's panel over its project's Home, where Home's rows and chat box open it. */
export function ProjectHomeRequirementPanelPage() {
  return (
    <RequirementPanelOverPage
      pageUnder={<ProjectHomeTab />}
      closePath={(project) => projectTabPath(project, "home")}
      panelPath={projectHomeRequirementPanelPath}
    />
  )
}

/**
 * A project's Requirements tab, with a requirement's panel over it when the address names one. One
 * route for both, so the list stays on the page while a panel opens and closes.
 */
export function ProjectRequirementsPage() {
  return (
    <RequirementPanelOverPage
      pageUnder={<ProjectRequirementsTab />}
      closePath={(project) => projectTabPath(project, "requirements")}
      panelPath={projectRequirementPanelPath}
    />
  )
}
