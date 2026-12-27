import type { ProjectId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { Loading, Match, Switch } from "solid-js"
import { QuietAgentOsMark } from "@/components/agent-os-mark.tsx"
import { GroupedListLoading } from "@/components/grouped-list-loading.tsx"
import { Skeleton } from "@/ui/skeleton.tsx"
import { createRequirementOverview } from "../api/requirement-overview.ts"
import { greetingForHour, groupRequirements, homeSummary } from "../utils/requirement-groups.ts"
import { NeedsYouSection } from "./needs-you-section.tsx"
import { RequirementGroupList } from "./requirement-group-list.tsx"

function HomeOverviewLoading() {
  return (
    <>
      <div class="flex flex-col gap-2" aria-hidden="true">
        <Skeleton class="h-9 w-72" />
        <Skeleton class="h-6 w-96 max-w-full" />
      </div>
      <GroupedListLoading label="Loading requirements" groupCount={2} />
    </>
  )
}

function GreetingAndSummary(props: { greeting: string; summary: string }) {
  return (
    <div class="flex flex-col gap-2">
      <h2 class="text-3xl leading-tight font-medium tracking-tight">{props.greeting}</h2>
      <p class="text-base text-zinc-600">{props.summary}</p>
    </div>
  )
}

/** No requirement yet: only the soft logo and one line in the middle, above the box at the bottom. */
function NothingToShowYet(props: { greeting: string }) {
  return (
    <div class="flex grow flex-col items-center justify-center gap-6 pb-20 text-center">
      <QuietAgentOsMark />
      <h2 class="text-2xl font-medium tracking-tight">{props.greeting} What do you want built?</h2>
    </div>
  )
}

/**
 * The top of a project's Home: the greeting and summary, what needs the user, and the requirements.
 * `toolCallsThatWait` comes from another feature, so Home shows it under the questions. With no
 * requirement yet, it shows only a greeting in the middle.
 */
export function HomeOverview(props: { project: ProjectId; toolCallsThatWait?: JSX.Element }) {
  const overview = createRequirementOverview(props.project)
  const greeting = `${greetingForHour(new Date().getHours())}.`
  return (
    <Loading fallback={<HomeOverviewLoading />}>
      <Switch>
        <Match when={overview().rows.length === 0}>
          <NothingToShowYet greeting={greeting} />
        </Match>
        <Match when={overview().rows.length > 0}>
          <GreetingAndSummary greeting={greeting} summary={homeSummary(overview().rows)} />
          <NeedsYouSection questions={overview().openQuestions} />
          {props.toolCallsThatWait}
          <RequirementGroupList groups={groupRequirements(overview().rows)} />
        </Match>
      </Switch>
    </Loading>
  )
}
