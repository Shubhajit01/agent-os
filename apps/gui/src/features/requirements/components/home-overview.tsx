import { Loading } from "solid-js"
import { createRequirementOverview } from "../api/requirement-overview.ts"
import { greetingForHour, groupRequirements, homeSummary } from "../utils/requirement-groups.ts"
import { NeedsYouSection } from "./needs-you-section.tsx"
import { RequirementGroupList } from "./requirement-group-list.tsx"

/** Home's top: the greeting and summary, what needs the user, and the requirements. */
export function HomeOverview() {
  const overview = createRequirementOverview()
  const greeting = `${greetingForHour(new Date().getHours())}.`
  return (
    <Loading fallback={<p class="text-zinc-500">Loading</p>}>
      <div class="flex flex-col gap-2">
        <h1 class="text-4xl leading-tight font-medium tracking-tight">{greeting}</h1>
        <p class="text-base text-zinc-600">{homeSummary(overview().rows)}</p>
      </div>
      <NeedsYouSection questions={overview().openQuestions} />
      <RequirementGroupList groups={groupRequirements(overview().rows)} />
    </Loading>
  )
}
