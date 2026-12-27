import { ProjectCommands, type ProjectCommandsState } from "@agent-os/domain"
import { Option, Schema } from "effect"
import { type Accessor, createSignal } from "solid-js"

/** The commands as the user types them: lines of text, empty lines still in the list. */
export interface CommandLines {
  readonly install: string
  readonly checks: ReadonlyArray<string>
}

export const commandLinesOf = (commands: ProjectCommands): CommandLines => ({
  install: commands.install ?? "",
  checks: commands.checks,
})

/** The commands that the lines say, or `None` when a line is not a valid command. */
export const commandsOf = (lines: CommandLines): Option.Option<ProjectCommands> => {
  const install = lines.install.trim()
  const checks = lines.checks.map((check) => check.trim()).filter((check) => check !== "")
  return Schema.decodeUnknownOption(ProjectCommands)({
    ...(install === "" ? {} : { install }),
    checks,
  })
}

const sameCommands = (first: ProjectCommands, second: ProjectCommands) =>
  first.install === second.install &&
  first.checks.length === second.checks.length &&
  first.checks.every((check, index) => check === second.checks[index])

export const commandsOfState = (state: ProjectCommandsState): ProjectCommands =>
  state._tag === "Confirmed" ? state.commands : state.found

export interface ProjectCommandsEditing {
  /** The lines to show: the user's edits, or else what the daemon found or the user confirmed. */
  readonly shownLines: Accessor<CommandLines>
  readonly writeInstall: (install: string) => void
  readonly writeCheck: (index: number, check: string) => void
  readonly addCheck: () => void
  readonly removeCheck: (index: number) => void
  /** Whether the lines can be confirmed now: changed or not yet confirmed, and all valid. */
  readonly canConfirm: Accessor<boolean>
  readonly hasInvalidCommand: Accessor<boolean>
  /**
   * Sends the commands with `confirmCommands`. The user's lines stay until the save worked, so a
   * failed save loses nothing.
   */
  readonly confirm: (
    confirmCommands: (commands: ProjectCommands) => Promise<boolean>,
  ) => Promise<void>
}

/** The install and check commands of a project's Settings tab, edited as lines of text. */
export function createProjectCommandsEditing(
  savedState: Accessor<ProjectCommandsState>,
): ProjectCommandsEditing {
  const [editedLines, setEditedLines] = createSignal<CommandLines | undefined>(undefined)
  const shownLines = () => editedLines() ?? commandLinesOf(commandsOfState(savedState()))
  const edit = (change: (lines: CommandLines) => CommandLines) =>
    setEditedLines(change(shownLines()))
  const validCommands = () => commandsOf(shownLines())
  const hasInvalidCommand = () => Option.isNone(validCommands())
  const canConfirm = () =>
    Option.match(validCommands(), {
      onNone: () => false,
      onSome: (commands) =>
        savedState()._tag === "WaitingForUserToConfirm" ||
        !sameCommands(commands, commandsOfState(savedState())),
    })
  const confirm = async (confirmCommands: (commands: ProjectCommands) => Promise<boolean>) => {
    const commands = validCommands()
    if (Option.isNone(commands)) return
    if (await confirmCommands(commands.value)) setEditedLines(undefined)
  }
  return {
    shownLines,
    writeInstall: (install) => edit((lines) => ({ ...lines, install })),
    writeCheck: (index, check) =>
      edit((lines) => ({
        ...lines,
        checks: lines.checks.map((shown, shownIndex) => (shownIndex === index ? check : shown)),
      })),
    addCheck: () => edit((lines) => ({ ...lines, checks: [...lines.checks, ""] })),
    removeCheck: (index) =>
      edit((lines) => ({
        ...lines,
        checks: lines.checks.filter((_, shownIndex) => shownIndex !== index),
      })),
    canConfirm,
    hasInvalidCommand,
    confirm,
  }
}
