import type { ProjectCommand, ProjectCommands, ProjectCommandsState } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

/** The commands as the user types them: lines of text, empty lines still in the list. */
export interface CommandLines {
  readonly install: string
  readonly checks: ReadonlyArray<string>
}

const MOST_CHARACTERS_IN_A_COMMAND = 1000

export const commandLinesOf = (commands: ProjectCommands): CommandLines => ({
  install: commands.install ?? "",
  checks: commands.checks,
})

export const commandsOf = (lines: CommandLines): ProjectCommands => {
  const install = lines.install.trim()
  const checks = lines.checks.map((check) => check.trim()).filter((check) => check !== "")
  return {
    ...(install === "" ? {} : { install: install as ProjectCommand }),
    checks: checks as unknown as ReadonlyArray<ProjectCommand>,
  }
}

const isTooLong = (lines: CommandLines) =>
  [lines.install, ...lines.checks].some((line) => line.trim().length > MOST_CHARACTERS_IN_A_COMMAND)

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
  /** Whether the lines can be confirmed now: new, or not yet confirmed, and not too long. */
  readonly canConfirm: Accessor<boolean>
  readonly tooLong: Accessor<boolean>
  readonly commandsToConfirm: () => ProjectCommands
  /** Drops the user's edits, so the lines show the daemon's answer again. */
  readonly stopEditing: () => void
}

/** The install and check commands of a project's Settings tab, edited as lines of text. */
export function createProjectCommandsEditing(
  savedState: Accessor<ProjectCommandsState>,
): ProjectCommandsEditing {
  const [editedLines, setEditedLines] = createSignal<CommandLines | undefined>(undefined)
  const shownLines = () => editedLines() ?? commandLinesOf(commandsOfState(savedState()))
  const edit = (change: (lines: CommandLines) => CommandLines) =>
    setEditedLines(change(shownLines()))
  const commandsToConfirm = () => commandsOf(shownLines())
  const tooLong = () => isTooLong(shownLines())
  const canConfirm = () =>
    !tooLong() &&
    (savedState()._tag === "WaitingForUserToConfirm" ||
      !sameCommands(commandsToConfirm(), commandsOfState(savedState())))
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
    tooLong,
    commandsToConfirm,
    stopEditing: () => setEditedLines(undefined),
  }
}
