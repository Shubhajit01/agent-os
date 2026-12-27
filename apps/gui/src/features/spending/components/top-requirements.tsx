import { requirementNumberText, type SpendingOverview } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { projectRequirementPanelPath } from "@/lib/screen-paths.ts"
import { amountInWords, amountOf, type SpendingMeasure } from "@/lib/spending-amounts.ts"
import { ListRow } from "@/ui/list-row.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import { largestFirst } from "../utils/spending-ranking.ts"

const MOST_REQUIREMENTS_SHOWN = 10

/** The requirements that used the most. A row opens the requirement. */
export function TopRequirements(props: { overview: SpendingOverview; measure: SpendingMeasure }) {
  const shownRequirements = () =>
    largestFirst(props.overview.byRequirement, props.measure).slice(0, MOST_REQUIREMENTS_SHOWN)
  const projectName = (project: string) =>
    props.overview.byProject.find((row) => row.project === project)?.name ?? ""
  return (
    <Show when={shownRequirements().length > 0}>
      <section class="flex flex-col gap-4">
        <SectionHeading>Largest requirements</SectionHeading>
        <div class="border-b border-zinc-100">
          <For each={shownRequirements()} keyed={(row) => row.requirement}>
            {(row) => (
              <ListRow
                href={projectRequirementPanelPath(row().project, row().requirement)}
                class="grid-cols-[64px_minmax(0,1fr)_minmax(0,160px)_120px]"
              >
                <span class="text-xs whitespace-nowrap text-zinc-500">
                  {requirementNumberText(row())}
                </span>
                <span class="truncate text-sm font-medium">{row().name}</span>
                <span class="truncate text-sm text-zinc-500">{projectName(row().project)}</span>
                <span class="text-right text-sm font-medium tabular-nums">
                  {amountInWords(amountOf(row().total, props.measure), props.measure)}
                </span>
              </ListRow>
            )}
          </For>
        </div>
      </section>
    </Show>
  )
}
