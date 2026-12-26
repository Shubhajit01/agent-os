import type { SetupPartState } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { Match, Show, Switch } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { ProgressBar } from "@/ui/progress-bar.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { Spinner } from "@/ui/spinner.tsx"
import {
  downloadProgressOf,
  type SetupLineMark,
  type SetupLineStatus,
  userActionInWords,
} from "../utils/setup-lines.ts"

const MARK_LOOK: Record<Exclude<SetupLineMark, "Working" | "Ready">, string> = {
  ToDo: "border-[1.5px] border-zinc-300",
  NeedsTheUser: "border-[1.5px] border-amber-500",
  Failed: "border-[1.5px] border-red-600",
  NotNeeded: "border-[1.5px] border-zinc-200",
}

/** The sign in front of a step or an agent. The check stays in the page, so that it comes in when the part gets ready. */
export function SetupMark(props: { mark: SetupLineMark; title: string }) {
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

/** The status in words, at the right of a step or an agent. A screen reader hears each change. */
export function SetupStatusWords(props: { status: SetupLineStatus }) {
  return (
    <span
      role="status"
      class={["shrink-0 text-sm leading-6", STATUS_WORDS_LOOK[props.status.mark]]}
    >
      {props.status.words}
    </span>
  )
}

/** What a state has to say under its line: the download, what the user must do now, why it failed. */
export function SetupStateDetails(props: { title: string; state: SetupPartState }) {
  const failure = () => (props.state._tag === "Failed" ? props.state.reason : undefined)
  return (
    <>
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
    </>
  )
}

/**
 * One step of the setup guide, the same before, during and after the install. The steps that need
 * a look now are `Open`: a white card with all they say. The others are one quiet line.
 */
export function SetupStep(props: {
  title: string
  description: string
  status: SetupLineStatus
  look: "Open" | "Quiet"
  children?: JSX.Element
}) {
  const saysWhatItIsFor = () => props.status.mark !== "Ready" && props.status.mark !== "NotNeeded"
  return (
    <li
      class={[
        "grid grid-cols-[20px_minmax(0,1fr)] gap-x-4 rounded-2xl px-4 transition-colors duration-250 ease-out",
        props.look === "Open" ? "bg-white py-5" : "py-3",
      ]}
    >
      <span class="flex h-6 items-center">
        <SetupMark mark={props.status.mark} title={props.title} />
      </span>
      <div class="flex min-w-0 flex-col gap-4">
        <div class="flex min-h-6 items-start justify-between gap-4">
          <div class="flex flex-col gap-0.5">
            <span
              class={[
                "text-base font-medium",
                { "text-zinc-500": props.status.mark === "NotNeeded" },
              ]}
            >
              {props.title}
            </span>
            <Show when={saysWhatItIsFor()}>
              <span class="text-sm text-zinc-600">{props.description}</span>
            </Show>
          </div>
          <SetupStatusWords status={props.status} />
        </div>
        <Show when={props.look === "Open"}>{props.children}</Show>
      </div>
    </li>
  )
}
