import type { Discussion } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"
import type { RequirementRow } from "../utils/requirement-groups.ts"

/** An open question of a requirement, with where it comes from. */
export interface OpenQuestion {
  readonly row: RequirementRow
  readonly discussion: Discussion
}

/** Every requirement of every project, and the open questions, as Home shows them. */
export interface RequirementOverview {
  readonly rows: ReadonlyArray<RequirementRow>
  readonly openQuestions: ReadonlyArray<OpenQuestion>
}

const loadRequirementOverview = (daemon: DaemonClient) =>
  Effect.gen(function* () {
    const projects = yield* daemon["project.list"]()
    const rowsOfEachProject = yield* Effect.forEach(
      projects.filter((project) => project.status === "ok"),
      (project) =>
        Effect.gen(function* () {
          const { requirements, discussions, projectTasks } = yield* Effect.all(
            {
              requirements: daemon["requirement.list"]({ project: project.id }),
              discussions: daemon["discussion.list"]({ project: project.id }),
              projectTasks: daemon["task.list"]({ project: project.id }),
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
              projectTasks,
            }),
          )
        }),
      { concurrency: "unbounded" },
    )
    const rows = rowsOfEachProject.flat()
    const openQuestions = rows.flatMap((row) =>
      row.openQuestions.map((discussion) => ({ row, discussion })),
    )
    return { rows, openQuestions }
  })

/**
 * Home's requirements and open questions, from the daemon. It loads again after each change the
 * daemon reports. Read it under `Loading`.
 */
export function createRequirementOverview(): Accessor<RequirementOverview> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(loadRequirementOverview(daemon))
  })
}
