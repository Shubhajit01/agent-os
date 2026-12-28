import type { ProjectId, RequirementId } from "@agent-os/domain"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { pausedProject, resumedProject } from "../utils/expected-tasks.ts"

export interface SchedulerPausing {
  /** `scheduler.pause`: a safety stop. Attempts in flight stop. */
  readonly pauseProject: (project: ProjectId) => void
  /** `scheduler.resume`. */
  readonly resumeProject: (project: ProjectId) => void
}

/** "Pause project" and "Resume" on a project's Tasks tab, and on the graph of `shownGraph`. */
export function createSchedulerPausing(shownGraph?: RequirementId): SchedulerPausing {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  return {
    pauseProject: (project) =>
      changeAtOnce({
        expectedChanges: pausedProject(project, shownGraph),
        save: daemon["scheduler.pause"]({ project }),
        whenNotSaved: showNoticeWhenNotSaved("The project did not pause"),
      }),
    resumeProject: (project) =>
      changeAtOnce({
        expectedChanges: resumedProject(project, shownGraph),
        save: daemon["scheduler.resume"]({ project }),
        whenNotSaved: showNoticeWhenNotSaved("The project did not resume"),
      }),
  }
}
