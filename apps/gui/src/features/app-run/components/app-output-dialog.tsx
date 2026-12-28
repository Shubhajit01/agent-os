import type { AppRunEnd, ProjectId } from "@agent-os/domain"
import { Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Dialog, DialogCloseButton, DialogTitle } from "@/ui/dialog.tsx"
import { LineList } from "@/ui/line-list.tsx"
import { createAppOutputOnScreen } from "../stores/app-output.ts"

const howItFailed = (end: AppRunEnd | undefined): string | undefined => {
  if (end?._tag === "EndedWithCode") return `The app ended with code ${end.exitCode}.`
  if (end?._tag === "DidNotStart") return `The app did not start: ${end.problem}`
  return undefined
}

function AppOutputLines(props: { project: ProjectId }) {
  const output = createAppOutputOnScreen(props.project)
  return (
    <LineList
      label="Output"
      goToEndLabel="Go to the newest"
      lineCount={output.lines().length}
      onWidthChange={(charactersPerLine) => output.fitTo(charactersPerLine)}
    >
      {(index) => <span>{output.lines()[index]}</span>}
    </LineList>
  )
}

/** What the app of the project printed, live while the dialog is open. */
export function AppOutputDialog(props: {
  project: ProjectId
  end: AppRunEnd | undefined
  open: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={props.open} onClose={props.onClose} size="page">
      <header class="flex h-14 shrink-0 items-center gap-3 border-b border-line px-5">
        <DialogTitle size="small">Output</DialogTitle>
        <Show when={howItFailed(props.end)}>{(failure) => <AlertText>{failure()}</AlertText>}</Show>
        <span class="grow" />
        <DialogCloseButton />
      </header>
      <AppOutputLines project={props.project} />
    </Dialog>
  )
}
