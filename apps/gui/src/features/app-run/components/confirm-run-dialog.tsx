import { ProjectCommand } from "@agent-os/domain"
import { Option, Schema } from "effect"
import { createSignal, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { Dialog, DialogActions, DialogDescription, DialogHeader } from "@/ui/dialog.tsx"
import { Input } from "@/ui/input.tsx"

function ConfirmRunForm(props: {
  found: ProjectCommand
  isStarting: boolean
  problem: string | undefined
  onRun: (command: ProjectCommand) => void
}) {
  const [typed, setTyped] = createSignal<string>()
  const shown = () => typed() ?? props.found
  const command = () => Schema.decodeUnknownOption(ProjectCommand)(shown().trim())
  const run = () => {
    const ready = command()
    if (Option.isSome(ready)) props.onRun(ready.value)
  }
  return (
    <>
      <div class="flex flex-col gap-3">
        <DialogDescription>This runs code of your project on this computer.</DialogDescription>
        <Input
          aria-label="Run command"
          value={shown()}
          onValueChange={(text) => setTyped(text)}
          onKeyDown={(event) => {
            if (event.key === "Enter") run()
          }}
        />
        <Show when={props.problem}>{(problem) => <AlertText>{problem()}</AlertText>}</Show>
      </div>
      <DialogActions>
        <Button
          variant="primary"
          busy={props.isStarting}
          disabled={Option.isNone(command())}
          onClick={run}
        >
          Run
        </Button>
      </DialogActions>
    </>
  )
}

/** The first run of a command that Agent OS found: the user reads it, can change it, and runs it. */
export function ConfirmRunDialog(props: {
  open: boolean
  onClose: () => void
  found: ProjectCommand
  isStarting: boolean
  problem: string | undefined
  onRun: (command: ProjectCommand) => void
}) {
  return (
    <Dialog open={props.open} onClose={props.onClose} closeOnOutsidePress={false}>
      <DialogHeader title="Run the app" />
      <ConfirmRunForm
        found={props.found}
        isStarting={props.isStarting}
        problem={props.problem}
        onRun={(command) => props.onRun(command)}
      />
    </Dialog>
  )
}
