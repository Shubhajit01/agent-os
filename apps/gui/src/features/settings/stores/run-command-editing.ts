import { type AppRunCommandState, ProjectCommand } from "@agent-os/domain"
import { Option, Schema } from "effect"
import { type Accessor, createSignal } from "solid-js"

const savedTextOf = (state: AppRunCommandState | undefined): string => {
  if (state?._tag === "Confirmed") return state.command
  return state?._tag === "WaitingForUserToConfirm" ? state.found : ""
}

export interface RunCommandEditing {
  /** The user's text, or else the command that the daemon found or the user saved. */
  readonly shownText: Accessor<string>
  readonly write: (text: string) => void
  readonly isInvalid: Accessor<boolean>
  /** The command to save, or `undefined` when there is nothing new to save. */
  readonly commandToSave: Accessor<ProjectCommand | undefined>
  /** Puts the saved command back on screen. */
  readonly dropEdits: () => void
}

/** The run command of a project's Settings tab, edited as one line. */
export function createRunCommandEditing(
  savedState: Accessor<AppRunCommandState | undefined>,
): RunCommandEditing {
  const [editedText, setEditedText] = createSignal<string | undefined>(undefined)
  const shownText = () => editedText() ?? savedTextOf(savedState())
  const typedCommand = () => Schema.decodeUnknownOption(ProjectCommand)(shownText().trim())
  const isSaved = (command: ProjectCommand) => {
    const state = savedState()
    return state?._tag === "Confirmed" && state.command === command
  }
  return {
    shownText,
    write: (text) => setEditedText(text),
    isInvalid: () => shownText().trim() !== "" && Option.isNone(typedCommand()),
    commandToSave: () =>
      Option.getOrUndefined(Option.filter(typedCommand(), (command) => !isSaved(command))),
    dropEdits: () => setEditedText(undefined),
  }
}
