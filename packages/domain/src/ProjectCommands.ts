import { Schema } from "effect"

// The commands that Agent OS itself runs around the work of an agent (docs/execution.md, D13).

/** One command as the user types it in a terminal: one line, run by the shell. */
export const ProjectCommand = Schema.String.check(
  Schema.isPattern(/^\S(.*\S)?$/),
  Schema.isMaxLength(1000),
).pipe(Schema.brand("ProjectCommand"))
export type ProjectCommand = typeof ProjectCommand.Type

/** Without `install`, the agent installs what it needs. Without checks, only the agent tests its work. */
export const ProjectCommands = Schema.Struct({
  /** Runs before the agent starts, such as `bun install --frozen-lockfile`. */
  install: Schema.optionalKey(ProjectCommand),
  /** Run one after the other when the agent has finished, such as `bun run test`. */
  checks: Schema.Array(ProjectCommand),
})
export type ProjectCommands = typeof ProjectCommands.Type

/**
 * The commands run code of the project with no agent in between, so none of them runs before the
 * user confirmed it.
 */
export const ProjectCommandsState = Schema.Union([
  /** `found`: what the files of the project say, for the user to correct and confirm. */
  Schema.TaggedStruct("WaitingForUserToConfirm", { found: ProjectCommands }),
  Schema.TaggedStruct("Confirmed", { commands: ProjectCommands }),
])
export type ProjectCommandsState = typeof ProjectCommandsState.Type
