import type { JSX } from "@solidjs/web"
import { Loading, Match, Switch } from "solid-js"
import { GroupedListLoading } from "@/components/grouped-list-loading.tsx"
import { NoProjectYetState } from "@/components/no-project-yet-state.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createRequirementOverview } from "../api/requirement-overview.ts"
import { greetingForHour, groupRequirements, homeSummary } from "../utils/requirement-groups.ts"
import { NeedsYouSection } from "./needs-you-section.tsx"
import { RequirementGroupList } from "./requirement-group-list.tsx"

function HomeOverviewLoading() {
  return (
    <>
      <div class="flex flex-col gap-2" aria-hidden="true">
        <Skeleton class="h-11 w-72" />
        <Skeleton class="h-6 w-96 max-w-full" />
      </div>
      <GroupedListLoading label="Loading requirements" groupCount={2} />
    </>
  )
}

/**
 * Home's top: the greeting and summary, what needs the user, and the requirements.
 * `toolCallsThatWait` comes from another feature, so Home shows it under the questions.
 * With no project yet, or no requirement yet, Home says what to do first.
 */
export function HomeOverview(props: { toolCallsThatWait?: JSX.Element }) {
  const overview = createRequirementOverview()
  const greeting = `${greetingForHour(new Date().getHours())}.`
  return (
    <Loading fallback={<HomeOverviewLoading />}>
      <div class="flex flex-col gap-2">
        <h1 class="text-4xl leading-tight font-medium tracking-tight">{greeting}</h1>
        <p class="text-base text-zinc-600">
          {overview().readableProjectCount === 0
            ? "Start with a project."
            : homeSummary(overview().rows)}
        </p>
      </div>
      <Switch>
        <Match when={overview().readableProjectCount === 0}>
          <NoProjectYetState text="A project is a git repo on this computer. Add one, then say here what you want built: agents plan it and build it." />
        </Match>
        <Match when={overview().rows.length === 0}>
          <EmptyState
            icon={<SolarIcon name="requirements" size={32} />}
            title="No requirement yet"
            text="Say what you want built in the box below. The agent asks what it needs to know and writes the requirement with you."
          />
        </Match>
        <Match when={overview().rows.length > 0}>
          <NeedsYouSection questions={overview().openQuestions} />
          {props.toolCallsThatWait}
          <RequirementGroupList groups={groupRequirements(overview().rows)} />
        </Match>
      </Switch>
    </Loading>
  )
}
