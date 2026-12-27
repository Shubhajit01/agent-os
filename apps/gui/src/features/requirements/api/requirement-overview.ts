import type { ProjectId } from "@agent-os/domain"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"
import { currentTasksOfRequirement } from "@/lib/requirement-tasks.ts"
import { groupOfRequirement, type RequirementRow } from "../utils/requirement-groups.ts"
import { planningOfRequirement } from "../utils/requirement-planning.ts"

/** The requirements of one project that have no final status, for its Home cards and its Requirements tab. */
export interface RequirementOverview {
  readonly rows: ReadonlyArray<RequirementRow>
}

const loadRequirementOverview = (daemon: DaemonClient, shownProject: ProjectId) =>
  Effect.gen(function* () {
    const projects = yield* daemon["project.list"]()
    const readableProjects = projects.filter(
      (project) => project.id === shownProject && project.status === "ok",
    )
    const rowsOfEachProject = yield* Effect.forEach(
      readableProjects,
      (project) =>
        Effect.gen(function* () {
          const { requirements, discussions, projectTasks, plans, scheduler } = yield* Effect.all(
            {
              requirements: daemon["requirement.list"]({ project: project.id }),
              discussions: daemon["discussion.list"]({ project: project.id }),
              projectTasks: daemon["task.list"]({ project: project.id }),
              scheduler: daemon["scheduler.status"]({ project: project.id }),
              plans: daemon["requirement.planningProgress"]({ project: project.id }),
            },
            { concurrency: "unbounded" },
          )
          return requirements.map(
            (requirement): RequirementRow => ({
              project,
              requirement,
              openQuestions: discussions.filter(
                (discussion) =>
                  discussion.requirementId === requirement.id && discussion.status === "open",
              ),
              planning: planningOfRequirement(requirement, plans, requirements),
              projectIsPaused: scheduler.paused,
              currentTasks: currentTasksOfRequirement(requirement, projectTasks),
            }),
          )
        }),
      { concurrency: "unbounded" },
    )
    const rows = rowsOfEachProject.flat().filter((row) => groupOfRequirement(row) !== undefined)
    return { rows }
  })

export const requirementOverviewQuestion = (
  project: ProjectId,
): DaemonQuestion<RequirementOverview> => ({
  key: `requirements of ${project}`,
  ask: (daemon) => loadRequirementOverview(daemon, project),
})

/**
 * The requirements of `project`, from the daemon. It loads again after each change
 * the daemon reports. Read it under `Loading`.
 */
export function createRequirementOverview(project: ProjectId): Accessor<RequirementOverview> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return requirementOverviewQuestion(project)
  })
}
