import type { SpendingOverview } from "@agent-os/domain"
import type { SpendingMeasure } from "@/lib/spending-amounts.ts"
import { SectionHeading } from "@/ui/page-header.tsx"
import { type RankedBar, RankedBars } from "@/ui/ranked-bars.tsx"
import { agentBarsOf, projectBarsOf } from "../utils/spending-ranking.ts"

function RankedSection(props: { title: string; bars: ReadonlyArray<RankedBar> }) {
  return (
    <section class="flex flex-col gap-4">
      <SectionHeading>{props.title}</SectionHeading>
      <RankedBars label={props.title} bars={props.bars} />
    </section>
  )
}

/** Which projects and which agents used the most. */
export function SpendingBreakdown(props: { overview: SpendingOverview; measure: SpendingMeasure }) {
  return (
    <div class="grid gap-x-16 gap-y-10 md:grid-cols-2">
      <RankedSection
        title="Projects"
        bars={projectBarsOf(props.overview.byProject, props.measure)}
      />
      <RankedSection title="Agents" bars={agentBarsOf(props.overview.byAgent, props.measure)} />
    </div>
  )
}
