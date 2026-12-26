import type { SetupPartState } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { Match, Show, Switch } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Label } from "@/ui/label.tsx"
import { ProgressBar } from "@/ui/progress-bar.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { Spinner } from "@/ui/spinner.tsx"
import {
  downloadProgressOf,
  type SetupLineMark,
  type SetupLineStatus,
  statusOfSetupLine,
  userActionInWords,
} from "../utils/setup-lines.ts"

const MARK_LOOK: Record<Exclude<SetupLineMark, "Working" | "Ready">, string> = {
  ToDo: "border-[1.5px] border-zinc-300",
  NeedsTheUser: "border-[1.5px] border-amber-500",
  Failed: "border-[1.5px] border-red-600",
  NotNeeded: "border-[1.5px] border-zinc-200",
}

/** The sign in front of a line. The check stays in the page, so that it comes in when the part gets ready. */
function SetupMark(props: { mark: SetupLineMark; title: string }) {
  const isReady = () => props.mark === "Ready"
  return (
    <span class="grid size-5 place-items-center *:col-start-1 *:row-start-1">
      <Switch>
        <Match when={props.mark === "Working"}>
          <Spinner label={`Setting up ${props.title}`} />
        </Match>
        <Match when={props.mark !== "Ready" && props.mark !== "Working" && props.mark}>
          {(mark) => <span aria-hidden="true" class={["size-4 rounded-full", MARK_LOOK[mark()]]} />}
        </Match>
      </Switch>
      <span
        aria-hidden="true"
        class={[
          "flex size-5 items-center justify-center rounded-full bg-running text-white transition-[opacity,scale] duration-250 ease-out",
          { "opacity-0 motion-safe:scale-90": !isReady() },
        ]}
      >
        <SolarIcon name="check" size={16} />
      </span>
    </span>
  )
}

const STATUS_WORDS_LOOK: Record<SetupLineMark, string> = {
  Ready: "text-zinc-500",
  ToDo: "text-zinc-500",
  Working: "text-zinc-900",
  NeedsTheUser: "text-amber-700",
  Failed: "text-red-700",
  NotNeeded: "text-zinc-400",
}

/**
 * One line of the setup, the same before, during and after the install: its sign, its name, and
 * its status in words. Under it: the download, what the user must do now, or why it failed.
 */
export function SetupLineRow(props: {
  title: string
  description?: string | undefined
  state: SetupPartState
  /** In the place of the status of `state`, such as "Not needed". */
  status?: SetupLineStatus | undefined
  /** In the place of the sign: the checkbox of an agent. The title is its label. */
  checkbox?: JSX.Element
  checkboxId?: string | undefined
  /** In the place of the status words, such as "Try again". */
  action?: JSX.Element
  children?: JSX.Element
}) {
  const status = () => props.status ?? statusOfSetupLine(props.state)
  const failure = () => (props.state._tag === "Failed" ? props.state.reason : undefined)
  return (
    <li class="grid grid-cols-[20px_minmax(0,1fr)] gap-x-4 border-t border-zinc-100 py-4">
      <span class="flex h-6 items-center">
        <Show
          when={props.checkboxId}
          fallback={<SetupMark mark={status().mark} title={props.title} />}
        >
          {props.checkbox}
        </Show>
      </span>
      <div class="flex min-w-0 flex-col gap-3">
        <div class="flex min-h-6 items-start justify-between gap-4">
          <div class="flex flex-col gap-0.5">
            <Show
              when={props.checkboxId}
              fallback={<span class="text-base font-medium">{props.title}</span>}
            >
              {(id) => (
                <Label for={id()} size="large">
                  {props.title}
                </Label>
              )}
            </Show>
            <Show when={props.description}>
              <span class="text-sm text-zinc-600">{props.description}</span>
            </Show>
          </div>
          <span
            role="status"
            class={["shrink-0 text-sm leading-6", STATUS_WORDS_LOOK[status().mark]]}
          >
            {status().words}
          </span>
        </div>
        <Show when={downloadProgressOf(props.state)}>
          {(download) => (
            <div class="flex items-center gap-4">
              <ProgressBar
                label={`Download of ${props.title}`}
                value={download().receivedBytes}
                max={download().totalBytes}
              />
              <span class="shrink-0 text-xs text-zinc-500 tabular-nums">{download().words}</span>
            </div>
          )}
        </Show>
        <Show when={userActionInWords(props.state)}>
          {(action) => (
            <p class="arrival-motion rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {action()}
            </p>
          )}
        </Show>
        <Show when={failure()}>{(reason) => <AlertText>{reason()}</AlertText>}</Show>
        {props.action}
        {props.children}
      </div>
    </li>
  )
}
