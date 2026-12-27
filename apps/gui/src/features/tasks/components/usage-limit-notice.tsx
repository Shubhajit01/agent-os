import type { SchedulerStatus } from "@agent-os/domain"
import { Show } from "solid-js"
import { momentInWords } from "@/lib/moment-in-words.ts"
import { Button } from "@/ui/button.tsx"
import type { SchedulerPausing } from "../stores/scheduler-pausing.ts"
import type { ProjectScheduler } from "../utils/task-groups.ts"

const usageLimitWaitOf = (status: SchedulerStatus) =>
  status.paused ? undefined : status.usageLimitWait

/** The agent reached its usage limit: when tasks start again, and "Try now". A paused project has its own notice. */
export function UsageLimitNotice(props: {
  scheduler: ProjectScheduler
  pausing: SchedulerPausing
}) {
  return (
    <Show when={usageLimitWaitOf(props.scheduler.status)}>
      {(wait) => (
        <section
          aria-label="Usage limit reached"
          class="flex flex-wrap items-center gap-4 rounded-xl bg-amber-50 px-4 py-3"
        >
          <div role="status" class="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
            <span class="text-sm font-medium text-amber-900">
              The agent reached its usage limit
            </span>
            <span class="text-sm text-amber-900">
              Tasks start again {momentInWords(wait().triesAgainAt)}.
            </span>
          </div>
          <Button
            busy={props.pausing.pausingState()._tag === "Resuming"}
            onClick={() => props.pausing.resumeProjects([props.scheduler.project])}
          >
            Try now
          </Button>
        </section>
      )}
    </Show>
  )
}
