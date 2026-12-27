import type {
  Agent,
  ProjectId,
  RequirementDetail,
  RequirementId,
  RequirementMessage,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"
import { type WorkNumberLinks, workNumberLinksOf } from "@/lib/work-number-links.ts"
import { planningOfRequirement, type RequirementPlanning } from "../utils/requirement-planning.ts"

/** What the requirement panel shows: the requirement, its chat, its project and the agent. */
export interface RequirementPanelData {
  readonly project: typeof ProjectSummary.Type | undefined
  readonly detail: RequirementDetail
  /** How its plan goes; it says something only while the requirement is `locked`. */
  readonly planning: RequirementPlanning
  /** No task of the project starts until the user resumes it. */
  readonly projectIsPaused: boolean
  readonly messages: ReadonlyArray<RequirementMessage>
  /** The links of the project's requirements and of this requirement's tasks. */
  readonly numberLinks: WorkNumberLinks
  /** The default agent, which the chat uses. `undefined`: no agent yet. */
  readonly agent: Agent | undefined
}

const loadRequirementPanelData = (daemon: DaemonClient, project: ProjectId, id: RequirementId) =>
  Effect.all(
    {
      projects: daemon["project.list"](),
      detail: daemon["requirement.get"]({ project, requirement: id }),
      requirements: daemon["requirement.list"]({ project }),
      plans: daemon["requirement.planningProgress"]({ project }),
      scheduler: daemon["scheduler.status"]({ project }),
      messages: daemon["requirement.messages"]({ project, requirement: id }),
      agents: daemon["agent.list"](),
    },
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map(
      ({
        projects,
        detail,
        requirements,
        plans,
        scheduler,
        messages,
        agents,
      }): RequirementPanelData => ({
        project: projects.find((candidate) => candidate.id === project),
        detail,
        planning: planningOfRequirement(detail.requirement, plans, requirements),
        projectIsPaused: scheduler.paused,
        numberLinks: workNumberLinksOf(project, { requirements, tasks: detail.tasks }),
        messages,
        agent: agents.find(({ isDefault }) => isDefault),
      }),
    ),
  )

export const requirementPanelQuestion = (
  project: ProjectId,
  id: RequirementId,
): DaemonQuestion<RequirementPanelData> => ({
  key: `panel of ${project} ${id}`,
  ask: (daemon) => loadRequirementPanelData(daemon, project, id),
})

/**
 * One requirement with its chat, from the daemon. It loads again after each change the daemon
 * reports, so a saved chat turn shows up. Read it under `Loading`.
 */
export function createRequirementPanelData(
  project: ProjectId,
  id: RequirementId,
): Accessor<RequirementPanelData> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return requirementPanelQuestion(project, id)
  })
}
