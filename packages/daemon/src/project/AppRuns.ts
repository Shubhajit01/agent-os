import type {
  AppRunCommandState,
  AppRunOutput,
  AppRunStatus,
  ProjectCommand,
  ProjectId,
  ProjectNotFound,
} from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type { StateError } from "../state/index.ts"
import type { AppRunsAlready } from "./Errors.ts"

/**
 * Runs the app of each project in the user's folder, from the Run button
 * (docs/plans/run-the-app.md). No agent and no model: the command comes from the project's files or
 * from the user. It runs only after the user confirmed it, and it gets no access to the forge. Each
 * status change is a `AppRunChanged` event of `daemon.watch`. All runs stop when the daemon stops.
 */
export class AppRuns extends Context.Service<
  AppRuns,
  {
    /**
     * The confirmed command, or the one that the files of the user's folder suggest. The files are read
     * each time, so a command that merged code brings shows the Run button.
     */
    readonly commandOf: (
      project: ProjectId,
    ) => Effect.Effect<AppRunCommandState, ProjectNotFound | StateError>
    /**
     * The user pressed Run: saves `command` as confirmed, then starts it in the user's folder. It
     * returns once the process started. The run goes on until `stop`, its own end, or the daemon's end.
     */
    readonly start: (
      project: ProjectId,
      command: ProjectCommand,
    ) => Effect.Effect<void, ProjectNotFound | AppRunsAlready | StateError>
    /** Stops the command and every process that it started. Nothing happens when no run is on. */
    readonly stop: (project: ProjectId) => Effect.Effect<void>
    readonly statusOf: (project: ProjectId) => Effect.Effect<AppRunStatus>
    /**
     * What the app printed: first the end of what it printed so far (at most `MAX_OUTPUT_BYTES`),
     * then each new piece while it runs. Ends when the run ends.
     */
    readonly watchOutput: (project: ProjectId) => Stream.Stream<AppRunOutput>
  }
>()("@agent-os/daemon/project/AppRuns") {}
