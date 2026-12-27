import type { Discussion, ProjectId } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"
import { currentTasksOfRequirement } from "@/lib/requirement-tasks.ts"
import { groupOfRequirement, type RequirementRow } from "../utils/requirement-groups.ts"
import { planningOfRequirement } from "../utils/requirement-planning.ts"

/** An open question of a requirement, with where it comes from. */
export interface OpenQuestion {
  readonly row: RequirementRow
  readonly discussion: Discussion
}

/** The requirements of one project that its Home shows (not the ones with a final status), and their open questions. */
export interface RequirementOverview {
  readonly rows: ReadonlyArray<RequirementRow>
  readonly openQuestions: ReadonlyArray<OpenQuestion>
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
    const openQuestions = rows.flatMap((row) =>
      row.openQuestions.map((discussion) => ({ row, discussion })),
    )
    return { rows, openQuestions }
  })

/**
 * The requirements and open questions of `project`, from the daemon. It loads again after each change
 * the daemon reports. Read it under `Loading`.
 */
export function createRequirementOverview(project: ProjectId): Accessor<RequirementOverview> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(loadRequirementOverview(daemon, project))
  })
}
