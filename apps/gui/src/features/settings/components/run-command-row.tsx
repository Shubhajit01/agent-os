import type { ProjectCommand, ProjectId } from "@agent-os/domain"
import { Show } from "solid-js"
import { createAppRunCommand } from "@/lib/app-run-command.ts"
import { Button } from "@/ui/button.tsx"
import { Input } from "@/ui/input.tsx"
import { createRunCommandEditing } from "../stores/run-command-editing.ts"
import type { SettingsChange } from "../stores/settings-change.ts"
import { SettingRow } from "./setting-parts.tsx"

/** The command of the Run button. Agent OS finds it in the project's files; the user can change it. */
export function RunCommandRow(props: { project: ProjectId; change: SettingsChange }) {
  const savedState = createAppRunCommand(props.project)
  const editing = createRunCommandEditing(savedState)
  const save = async (command: ProjectCommand) => {
    if (await props.change.confirmAppRunCommand(props.project, command)) editing.dropEdits()
  }
  const clear = async () => {
    if (await props.change.forgetAppRunCommand(props.project)) editing.dropEdits()
  }
  return (
    <SettingRow name="Run" description="Starts your app from the Run button, on this computer.">
      <div class="flex min-w-64 flex-1 flex-wrap items-center gap-2">
        <div class="flex min-w-48 flex-1 flex-col">
          <Input
            aria-label="Run command"
            value={editing.shownText()}
            onValueChange={(text) => editing.write(text)}
          />
        </div>
        <Show when={editing.commandToSave()}>
          {(command) => <Button onClick={() => void save(command())}>Save command</Button>}
        </Show>
        <Show when={savedState()?._tag === "Confirmed"}>
          <Button variant="quiet" onClick={() => void clear()}>
            Clear command
          </Button>
        </Show>
        <Show when={editing.isInvalid()}>
          <span class="text-xs text-red-700">The command is one line, up to 1000 characters.</span>
        </Show>
      </div>
    </SettingRow>
  )
}
