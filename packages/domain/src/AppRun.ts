import { Schema } from "effect"
import { ProjectCommand } from "./ProjectCommands.ts"

// The project's own app, run on the user's computer from the Run button
// (docs/plans/run-the-app.md). Agent OS finds the command in the project's files, with no agent.

/**
 * The command that starts the project's app, such as `bun run dev`. It runs code of the project with
 * no agent in between, so it runs only after the user confirmed it. The user can change it: each
 * project starts its app in its own way.
 */
export const AppRunCommandState = Schema.Union([
  /** The files of the user's folder name no command, and the user typed none: Run is hidden. */
  Schema.TaggedStruct("NoAppRunCommandFound", {}),
  /** `found`: what the files of the user's folder say, for the user to correct and confirm. */
  Schema.TaggedStruct("WaitingForUserToConfirm", { found: ProjectCommand }),
  Schema.TaggedStruct("Confirmed", { command: ProjectCommand }),
])
export type AppRunCommandState = typeof AppRunCommandState.Type

/** How the last run of the app ended. */
export const AppRunEnd = Schema.Union([
  Schema.TaggedStruct("StoppedByUser", {}),
  /** The command ended on its own, such as after an error in the project's code. */
  Schema.TaggedStruct("EndedWithCode", { exitCode: Schema.Int }),
  /** The shell could not start the command. */
  Schema.TaggedStruct("DidNotStart", { problem: Schema.String }),
])
export type AppRunEnd = typeof AppRunEnd.Type

/** The app of one project on this device. One run for each project at a time. */
export const AppRunStatus = Schema.Union([
  /** `lastEnd`: how the last run ended, since the daemon started. */
  Schema.TaggedStruct("NotRunning", { lastEnd: Schema.optionalKey(AppRunEnd) }),
  Schema.TaggedStruct("Running", {
    command: ProjectCommand,
    since: Schema.DateTimeUtcFromString,
    /** The first local web address that the app printed, such as `http://localhost:5173`. */
    address: Schema.optionalKey(Schema.String),
  }),
])
export type AppRunStatus = typeof AppRunStatus.Type

/** The app printed this text. Terminal colors stay in it: the GUI removes them. */
export const AppRunOutput = Schema.Struct({ text: Schema.String })
export type AppRunOutput = typeof AppRunOutput.Type
