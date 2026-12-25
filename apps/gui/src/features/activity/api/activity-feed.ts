import { type AttentionLevel, attentionLevelOfChange, type HistoryEntry } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"
import { mergeRowsWithNoGap } from "../utils/activity-days.ts"
import {
  type HistorySentence,
  isShownInActivity,
  type ProjectNames,
  sentenceOfHistoryEntry,
} from "../utils/history-sentences.ts"

/** One row of Activity. */
export interface ActivityRow {
  readonly project: typeof ProjectSummary.Type
  readonly entry: HistoryEntry
  readonly sentence: HistorySentence
  readonly attention: AttentionLevel
}

export interface ActivityFeed {
  readonly projects: ReadonlyArray<typeof ProjectSummary.Type>
  /** Every project's rows, newest first, with no gap (`mergeRowsWithNoGap`). */
  readonly rows: ReadonlyArray<ActivityRow>
  /** Some project has older history than the rows show. */
  readonly hasOlderHistory: boolean
}

const loadProjectActivity = (
  daemon: DaemonClient,
  project: typeof ProjectSummary.Type,
  entriesPerProject: number,
) =>
  Effect.all(
    {
      page: daemon["project.history"]({ project: project.id, limit: entriesPerProject }),
      requirements: daemon["requirement.list"]({ project: project.id }),
      tasks: daemon["task.list"]({ project: project.id }),
      discussions: daemon["discussion.list"]({ project: project.id }),
    },
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map(({ page, requirements, tasks, discussions }) => {
      const names: ProjectNames = {
        project: project.id,
        requirementText: (id) => requirements.find((r) => r.id === id)?.text ?? id,
        taskTitle: (id) => tasks.find((t) => t.id === id)?.spec.title ?? id,
        requirementOfTask: (id) => tasks.find((t) => t.id === id)?.requirementId,
        requirementOfDiscussion: (id) => discussions.find((d) => d.id === id)?.requirementId,
      }
      const oldestLoaded = page.entries.at(-1)
      return {
        ...(page.nextPageBefore === undefined || oldestLoaded === undefined
          ? {}
          : { oldestLoadedAtWhenMoreIsOlder: oldestLoaded.at }),
        rows: page.entries.filter(isShownInActivity).map(
          (entry): ActivityRow => ({
            project,
            entry,
            sentence: sentenceOfHistoryEntry(entry, names),
            attention: attentionLevelOfChange(entry.change),
          }),
        ),
      }
    }),
  )

const loadActivityFeed = (daemon: DaemonClient, entriesPerProject: number) =>
  Effect.gen(function* () {
    const projects = (yield* daemon["project.list"]()).filter((project) => project.status === "ok")
    const eachProject = yield* Effect.forEach(
      projects,
      (project) => loadProjectActivity(daemon, project, entriesPerProject),
      { concurrency: "unbounded" },
    )
    return {
      projects,
      rows: mergeRowsWithNoGap(eachProject, (row) => row.entry.at),
      hasOlderHistory: eachProject.some(
        (project) => project.oldestLoadedAtWhenMoreIsOlder !== undefined,
      ),
    }
  })

/**
 * Activity's rows: the newest `entriesPerProject` history entries of each project. They load
 * again after each event of `daemon.watch`, and when `entriesPerProject` grows. Read it under
 * `Loading`.
 */
export function createActivityFeed(entriesPerProject: Accessor<number>): Accessor<ActivityFeed> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(loadActivityFeed(daemon, entriesPerProject()))
  })
}
