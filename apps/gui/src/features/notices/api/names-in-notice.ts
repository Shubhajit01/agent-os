import type { ProjectId } from "@agent-os/domain"
import { Effect } from "effect"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { requirementNumberAndName } from "@/lib/work-number-links.ts"
import type { NamesInNotice } from "../utils/notice-of-event.ts"

export const loadNamesInNotice = (daemon: DaemonClient, project: ProjectId) =>
  Effect.all(
    {
      projects: daemon["project.list"](),
      requirements: daemon["requirement.list"]({ project }),
      tasks: daemon["task.list"]({ project }),
    },
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map(
      ({ projects, requirements, tasks }): NamesInNotice => ({
        projectName: projects.find(({ id }) => id === project)?.name ?? "A project",
        requirementNumberAndName: (id) => {
          const requirement = requirements.find((candidate) => candidate.id === id)
          return requirement === undefined ? "" : requirementNumberAndName(requirement)
        },
        task: (id) => tasks.find((candidate) => candidate.id === id),
      }),
    ),
  )
