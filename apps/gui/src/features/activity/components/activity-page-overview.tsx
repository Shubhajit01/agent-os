import type { AttentionLevel } from "@agent-os/domain"
import { For, Loading, Show } from "solid-js"
import { GroupedListLoading } from "@/components/grouped-list-loading.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { NoProjectYetState } from "@/components/no-project-yet-state.tsx"
import { ProjectTabs } from "@/components/project-tabs.tsx"
import { createProjectChoiceTabs, projectIsShown } from "@/lib/project-choice.ts"
import { Button } from "@/ui/button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { StatusDot, type StatusDotTone } from "@/ui/status-dot.tsx"
import { type ActivityRow, createActivityFeed } from "../api/activity-feed.ts"
import { createEntriesPerProjectLimit } from "../stores/entries-per-project-limit.ts"
import { groupRowsByDay, timeOfDayOf } from "../utils/activity-days.ts"
import { mergeRowsWithNoGap } from "../utils/history-merge.ts"
import { ATTENTION_LABEL } from "../utils/history-sentences.ts"

const ATTENTION_DOT_TONE: Record<AttentionLevel, StatusDotTone> = {
  blocksWork: "brand",
  decisionSoon: "amber",
  goodNews: "green",
  routine: "gray",
}

/** A row opens what it is about; a row with nothing to open is plain text. */
function ActivityRowView(props: { row: ActivityRow }) {
  return (
    <ListRow href={props.row.sentence.link} class="grid-cols-[48px_8px_minmax(0,1fr)_auto]">
      <span class="font-mono text-xs text-zinc-500">{timeOfDayOf(props.row.entry.at)}</span>
      <StatusDot tone={ATTENTION_DOT_TONE[props.row.attention]} />
      <span class="flex min-w-0 flex-col">
        <span class="flex items-center gap-2 text-sm font-medium">
          <ProjectIcon appearance={props.row.project.appearance} />
          <span class="truncate">{props.row.sentence.title}</span>
        </span>
        <Show when={props.row.sentence.detail}>
          {(detail) => <span class="truncate pl-6 text-xs text-zinc-500">{detail()}</span>}
        </Show>
      </span>
      <span class="text-xs whitespace-nowrap text-zinc-500">
        {ATTENTION_LABEL[props.row.attention] ?? ""}
      </span>
    </ListRow>
  )
}

/** Activity: every project's history, newest first, in days, with project tabs. */
export function ActivityPageOverview() {
  const limit = createEntriesPerProjectLimit()
  const feed = createActivityFeed(limit.entriesPerProject)
  const tabs = createProjectChoiceTabs()
  const shownProjects = () =>
    feed().filter((loaded) => projectIsShown(tabs.projectChoice(), loaded.project.id))
  const shownRows = () => mergeRowsWithNoGap(shownProjects(), (row) => row.entry.at)
  const shownProjectsHaveOlderHistory = () =>
    shownProjects().some((loaded) => loaded.oldestLoadedAtWhenMoreIsOlder !== undefined)
  return (
    <Loading fallback={<GroupedListLoading label="Loading activity" groupCount={2} />}>
      <Show
        when={feed().length > 0}
        fallback={
          <NoProjectYetState text="Activity shows what agents and you did in your projects. Add a project, a git repo on this computer, first." />
        }
      >
        <ProjectTabs projects={feed().map((loaded) => loaded.project)} tabs={tabs}>
          <Show
            when={shownRows().length > 0}
            fallback={
              <EmptyState
                icon={<SolarIcon name="activity" size={32} />}
                title="Nothing happened yet"
                text="When you add a requirement or an agent works on a task, it shows here, newest first."
              />
            }
          >
            <div class="flex flex-col gap-6">
              <For each={groupRowsByDay(shownRows(), (row) => row.entry.at, new Date())}>
                {(day) => (
                  <section aria-label={day.name} class="flex flex-col">
                    <h2 class="py-2 text-sm font-semibold text-zinc-600">{day.name}</h2>
                    <For each={day.rows}>{(row) => <ActivityRowView row={row} />}</For>
                  </section>
                )}
              </For>
            </div>
          </Show>
          <Show when={shownProjectsHaveOlderHistory() && limit.canShowOlder()}>
            <Button class="self-start" onClick={() => limit.showOlder()}>
              Show older
            </Button>
          </Show>
        </ProjectTabs>
      </Show>
    </Loading>
  )
}
