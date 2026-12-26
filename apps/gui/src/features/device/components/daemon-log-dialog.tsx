import type { DaemonLogLevel } from "@agent-os/domain"
import { Match, Show, Switch } from "solid-js"
import { Dialog, DialogCloseButton, DialogTitle } from "@/ui/dialog.tsx"
import { LineList } from "@/ui/line-list.tsx"
import { createDaemonLogOnScreen } from "../stores/daemon-log.ts"
import { type LogLine, timeOfLogLine } from "../utils/log-lines.ts"

/** The time and the level before the text, in characters, each with its space. */
const CHARACTERS_BEFORE_TEXT = 20

/** In a very narrow window the text still gets lines of this length, and the log scrolls sideways. */
const FEWEST_CHARACTERS_OF_TEXT = 20

const LEVEL_LOOK: Readonly<Record<DaemonLogLevel, string>> = {
  Info: "",
  Warning: "text-amber-400",
  Error: "text-red-400",
}

function LogLineRow(props: { line: LogLine }) {
  return (
    <>
      <span class="inline-block w-[10ch] text-zinc-400">
        <Show when={props.line.at}>
          {(at) => <time datetime={at().toISOString()}>{timeOfLogLine(at())}</time>}
        </Show>
      </span>
      <span class={["inline-block w-[10ch]", LEVEL_LOOK[props.line.level ?? "Info"]]}>
        {props.line.level === "Info" ? "" : props.line.level}
      </span>
      <span class={{ "text-zinc-400": props.line.isDetail }}>{props.line.text}</span>
    </>
  )
}

/** Follows the log while it is on the page. */
function DaemonLogLines() {
  const log = createDaemonLogOnScreen()
  return (
    <>
      <Switch>
        <Match when={log.logState()._tag === "LogUnavailable"}>
          <p class="bg-zinc-900 px-5 pt-4 text-sm text-zinc-200">The logs cannot be read now.</p>
        </Match>
        <Match when={log.logState()._tag === "Following" && log.lineCount() === 0}>
          <p class="bg-zinc-900 px-5 pt-4 text-sm text-zinc-400">No logs yet.</p>
        </Match>
      </Switch>
      <LineList
        label="Logs"
        goToEndLabel="Go to the newest"
        lineCount={log.lineCount()}
        onWidthChange={(charactersPerLine) =>
          log.fitTo(Math.max(FEWEST_CHARACTERS_OF_TEXT, charactersPerLine - CHARACTERS_BEFORE_TEXT))
        }
      >
        {(index) => <Show when={log.lineAt(index)}>{(line) => <LogLineRow line={line()} />}</Show>}
      </LineList>
    </>
  )
}

/** What Agent OS does on this computer and the errors it meets, live while the dialog is open. */
export function DaemonLogDialog(props: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={props.open} onClose={props.onClose} size="page">
      <header class="flex h-14 shrink-0 items-center border-b border-line px-5">
        <DialogTitle size="small">Logs</DialogTitle>
        <span class="grow" />
        <DialogCloseButton />
      </header>
      <DaemonLogLines />
    </Dialog>
  )
}
