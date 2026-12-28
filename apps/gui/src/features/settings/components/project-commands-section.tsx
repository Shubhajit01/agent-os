import type { ProjectId } from "@agent-os/domain"
import { For, Show } from "solid-js"
import { Button } from "@/ui/button.tsx"
import { Input } from "@/ui/input.tsx"
import { createProjectCommands } from "../api/project-commands.ts"
import { createProjectCommandsEditing } from "../stores/project-commands-editing.ts"
import type { SettingsChange } from "../stores/settings-change.ts"
import { RunCommandRow } from "./run-command-row.tsx"
import { SettingRow, SettingsSection } from "./setting-parts.tsx"

/**
 * The install and check commands of a project. They run code of the project on this computer, so
 * none runs before the user confirms them here; the daemon fills the lines from the project's
 * files, and the user can change them first.
 */
export function ProjectCommandsSection(props: { project: ProjectId; change: SettingsChange }) {
  const savedState = createProjectCommands(props.project, props.change.savedChangeCount)
  const editing = createProjectCommandsEditing(savedState)
  const waiting = () => savedState()._tag === "WaitingForUserToConfirm"
  return (
    <SettingsSection
      title="Commands"
      description="Agent OS runs the install command before each task and the checks after it, on this computer. They run code of the project."
    >
      <SettingRow
        name="Install"
        description="Runs before the agent starts. Empty: the agent installs what it needs."
      >
        <div class="min-w-64 flex-1">
          <Input
            aria-label="Install command"
            value={editing.shownLines().install}
            onValueChange={(install) => editing.writeInstall(install)}
          />
        </div>
      </SettingRow>
      <SettingRow
        name="Checks"
        description="Run one after the other when the agent has finished. Empty: only the agent tests its work."
      >
        <div class="flex min-w-64 flex-1 flex-col gap-2">
          <For each={editing.shownLines().checks} keyed={false}>
            {(check, index) => (
              <div class="flex gap-2">
                <div class="flex min-w-0 flex-1 flex-col">
                  <Input
                    aria-label={`Check command ${index + 1}`}
                    value={check()}
                    onValueChange={(text) => editing.writeCheck(index, text)}
                  />
                </div>
                <Button variant="quiet" onClick={() => editing.removeCheck(index)}>
                  Remove
                </Button>
              </div>
            )}
          </For>
          <div>
            <Button variant="quiet" onClick={() => editing.addCheck()}>
              Add a check
            </Button>
          </div>
        </div>
      </SettingRow>
      <SettingRow
        name={waiting() ? "Not confirmed yet" : "Confirmed"}
        description={
          waiting()
            ? "No command runs before you confirm."
            : "These commands run for each task of this project."
        }
      >
        <Show when={editing.hasInvalidCommand()}>
          <span class="text-xs text-red-700">Each command is one line, up to 1000 characters.</span>
        </Show>
        <Show when={editing.canConfirm()}>
          <Button
            variant="primary"
            busy={props.change.changeState()._tag === "Saving"}
            onClick={() =>
              editing.confirm((commands) =>
                props.change.confirmProjectCommands(props.project, commands),
              )
            }
          >
            {waiting() ? "Confirm commands" : "Save commands"}
          </Button>
        </Show>
      </SettingRow>
      <RunCommandRow project={props.project} change={props.change} />
    </SettingsSection>
  )
}
