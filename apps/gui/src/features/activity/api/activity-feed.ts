import {
  type AttentionLevel,
  attentionLevelOfChange,
  type HistoryEntry,
  type Requirement,
  type RequirementId,
  requirementNumberText,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"
import { requirementNumberAndName, taskNumberAndTitle } from "@/lib/work-number-links.ts"
import { ENTRIES_EACH_STEP } from "../stores/entries-per-project-limit.ts"
import type { LoadedProjectHistory } from "../utils/history-merge.ts"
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

/** What one project loaded, for `mergeRowsWithNoGap` over the projects on screen. */
export interface ProjectActivity extends LoadedProjectHistory<ActivityRow> {
  readonly project: typeof ProjectSummary.Type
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
      const wordsForRequirement =
        (wordsOf: (requirement: Requirement) => string) => (id: RequirementId) => {
          const requirement = requirements.find((r) => r.id === id)
          return requirement === undefined ? id : wordsOf(requirement)
        }
      const names: ProjectNames = {
        project: project.id,
        requirementNumber: wordsForRequirement(requirementNumberText),
        requirementNumberAndName: wordsForRequirement(requirementNumberAndName),
        taskNumberAndTitle: (id) => {
          const task = tasks.find((t) => t.id === id)
          return task === undefined ? id : taskNumberAndTitle(task)
        },
        requirementOfTask: (id) => tasks.find((t) => t.id === id)?.requirementId,
        requirementOfDiscussion: (id) => discussions.find((d) => d.id === id)?.requirementId,
      }
      const oldestLoaded = page.entries.at(-1)
      return {
        project,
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
    return yield* Effect.forEach(
      projects,
      (project) => loadProjectActivity(daemon, project, entriesPerProject),
      { concurrency: "unbounded" },
    )
  })

export const activityFeedQuestion = (
  entriesPerProject: number,
): DaemonQuestion<ReadonlyArray<ProjectActivity>> => ({
  key: `activity, ${entriesPerProject} entries of each project`,
  ask: (daemon) => loadActivityFeed(daemon, entriesPerProject),
  // Decision: "50 more" adds rows to the newest ones; an old longer list would take new rows away.
  isWorthKeeping: () => entriesPerProject === ENTRIES_EACH_STEP,
})

/**
 * Each project's newest `entriesPerProject` history entries, as rows. They load
 * again after each event of `daemon.watch`, and when `entriesPerProject` grows. Read it under
 * `Loading`.
 */
export function createActivityFeed(
  entriesPerProject: Accessor<number>,
): Accessor<ReadonlyArray<ProjectActivity>> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return activityFeedQuestion(entriesPerProject())
  })
}
