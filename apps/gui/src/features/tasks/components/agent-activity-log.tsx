import { For, Match, Show, Switch } from "solid-js"
import { Spinner } from "@/ui/spinner.tsx"
import { createTaskLiveLog } from "../stores/task-live-log.ts"
import type { AgentActivity } from "../utils/agent-activity.ts"
import { agentWorksOnTask, type TaskRow } from "../utils/task-groups.ts"

/** A long attempt has thousands of steps; the page holds the newest ones. */
const SHOWN_ACTIVITY_COUNT = 300

const ACTIVITY_TEXT_CLASS: Record<AgentActivity["look"], string> = {
  Words: "text-zinc-900",
  Thought: "text-zinc-500 italic",
  ToolCall: "font-mono text-xs leading-5 text-zinc-600",
  FailedToolCall: "font-mono text-xs leading-5 text-red-700",
}

const timeOfDay = (at: { readonly epochMilliseconds: number }) =>
  new Date(at.epochMilliseconds).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

function ActivityRow(props: { activity: AgentActivity }) {
  return (
    <li class="flex gap-3 border-t border-zinc-100 py-2 text-sm first:border-t-0">
      <span class="w-16 shrink-0 text-xs leading-5 text-zinc-400">
        {timeOfDay(props.activity.startedAt)}
      </span>
      <span
        class={[
          "min-w-0 grow whitespace-pre-wrap wrap-anywhere",
          ACTIVITY_TEXT_CLASS[props.activity.look],
        ]}
      >
        {props.activity.text}
      </span>
    </li>
  )
}

/** What the agent does in the task's current attempt, newest first; live while it works. */
export function AgentActivityLog(props: { row: TaskRow }) {
  const log = createTaskLiveLog(() => props.row)
  const agentWorks = () => agentWorksOnTask(props.row.task)
  const hasNoActivity = () => log.activities().length === 0
  return (
    <section aria-label="Agent activity" class="flex flex-col gap-2">
      <h3 class="flex items-center gap-2 text-sm font-medium">
        <Show when={agentWorks()} fallback="What the agent did">
          <Spinner label="The agent works" />
          What the agent does now
        </Show>
      </h3>
      <Switch>
        <Match when={log.liveLogState()._tag === "LogUnavailable" && hasNoActivity()}>
          <p class="text-sm text-zinc-500">The agent's steps cannot be read now.</p>
        </Match>
        <Match when={agentWorks() && hasNoActivity()}>
          <p class="text-sm text-zinc-500">
            The agent starts. Its first step shows here in a moment.
          </p>
        </Match>
        <Match when={log.liveLogState()._tag === "AttemptEnded" && hasNoActivity()}>
          <p class="text-sm text-zinc-500">The agent did nothing in this attempt.</p>
        </Match>
        <Match when={!hasNoActivity()}>
          <div
            role="log"
            aria-label="Steps of the agent, newest first"
            class="max-h-120 overflow-y-auto rounded-lg border border-line px-4 py-2"
          >
            <ol class="flex flex-col">
              <For each={log.activities().slice(0, SHOWN_ACTIVITY_COUNT)} keyed={false}>
                {(activity) => <ActivityRow activity={activity()} />}
              </For>
            </ol>
          </div>
        </Match>
      </Switch>
    </section>
  )
}

/** The newest step of the agent, in one line of a project's Tasks tab. */
export function NewestAgentActivity(props: { row: TaskRow; textBeforeFirstActivity: string }) {
  const log = createTaskLiveLog(() => props.row)
  return <>{log.activities()[0]?.text ?? props.textBeforeFirstActivity}</>
}
