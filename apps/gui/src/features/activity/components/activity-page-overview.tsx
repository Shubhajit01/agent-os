import type { AttentionLevel } from "@agent-os/domain"
import { For, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { ProjectTabs } from "@/components/project-tabs.tsx"
import { createProjectChoiceTabs, projectIsShown } from "@/lib/project-choice.ts"
import { type ActivityRow, createActivityFeed } from "../api/activity-feed.ts"
import { createEntriesPerProjectLimit } from "../stores/entries-per-project-limit.ts"
import { groupRowsByDay, timeOfDayOf } from "../utils/activity-days.ts"
import { mergeRowsWithNoGap } from "../utils/history-merge.ts"
import { ATTENTION_LABEL } from "../utils/history-sentences.ts"

const ATTENTION_DOT_CLASS: Record<AttentionLevel, string> = {
  blocksWork: "bg-brand",
  decisionSoon: "bg-amber-500",
  goodNews: "bg-green-500",
  routine: "bg-zinc-300",
}

const ROW_CLASS =
  "grid min-h-14 grid-cols-[48px_8px_minmax(0,1fr)_auto] items-center gap-4 border-t border-zinc-100 px-3 py-2"

function ActivityRowContent(props: { row: ActivityRow }) {
  return (
    <>
      <span class="font-mono text-xs text-zinc-500">{timeOfDayOf(props.row.entry.at)}</span>
      <span
        aria-hidden="true"
        class={`size-2 rounded-full ${ATTENTION_DOT_CLASS[props.row.attention]}`}
      />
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
    </>
  )
}

/** A row opens what it is about; a row with nothing to open is plain text. */
function ActivityRowView(props: { row: ActivityRow }) {
  return (
    <Show
      when={props.row.sentence.link}
      fallback={
        <div class={ROW_CLASS}>
          <ActivityRowContent row={props.row} />
        </div>
      }
    >
      {(link) => (
        <a href={link()} class={`${ROW_CLASS} hover:bg-zinc-50`}>
          <ActivityRowContent row={props.row} />
        </a>
      )}
    </Show>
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
    <Loading fallback={<p class="text-zinc-500">Loading</p>}>
      <ProjectTabs projects={feed().map((loaded) => loaded.project)} tabs={tabs} />
      <Show
        when={shownRows().length > 0}
        fallback={<p class="text-sm text-zinc-500">Nothing happened here yet.</p>}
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
        <button
          type="button"
          class="h-8 self-start rounded-lg border border-zinc-200 bg-white px-3 text-sm hover:bg-zinc-50"
          onClick={() => limit.showOlder()}
        >
          Show older
        </button>
      </Show>
    </Loading>
  )
}
