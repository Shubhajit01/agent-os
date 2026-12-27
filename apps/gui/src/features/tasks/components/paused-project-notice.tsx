import { Show } from "solid-js"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { Button, ButtonLink } from "@/ui/button.tsx"
import type { SchedulerPausing } from "../stores/scheduler-pausing.ts"
import type { PausedProject } from "../utils/paused-project.ts"

/** Work of a project is paused: why, what still runs, and how the user continues. */
export function PausedProjectNotice(props: { paused: PausedProject; pausing: SchedulerPausing }) {
  return (
    <section
      aria-label={`${props.paused.projectName} is paused`}
      class="flex flex-wrap items-center gap-4 rounded-xl bg-amber-50 px-4 py-3"
    >
      <div role="status" class="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
        <span class="text-sm font-medium text-amber-900">{props.paused.projectName} is paused</span>
        <span class="max-h-24 overflow-y-auto text-sm wrap-anywhere text-amber-900">
          <TextWithNumberLinks text={props.paused.whyItPaused} links={props.paused.numberLinks} />
        </span>
        <span class="text-xs leading-snug text-amber-800">
          <TextWithNumberLinks
            text={props.paused.whatHappensNow}
            links={props.paused.numberLinks}
          />
        </span>
      </div>
      <Show when={props.paused.repair}>
        {(repair) => <ButtonLink href={repair().href}>{repair().label}</ButtonLink>}
      </Show>
      <Button
        busy={props.pausing.pausingState()._tag === "Resuming"}
        onClick={() => props.pausing.resumeProjects([props.paused.project])}
      >
        Resume
      </Button>
    </section>
  )
}
