import type { AppRunOutput, AppRunStatus, ProjectId, ProjectNotFound } from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type { StateError } from "../state/index.ts"
import type { AppAlreadyRunning, NoConfirmedAppRunCommand } from "./Errors.ts"

/**
 * Runs the app of each project in the user's folder, from the Run button
 * (docs/plans/run-the-app.md). No agent and no model. It runs only the command that the user
 * confirmed (`AppRunCommands`), and the command gets no access to the forge. Each status change is an
 * `AppRunChanged` event of `daemon.watch`. All runs stop when the daemon stops or the project is
 * forgotten.
 */
export class AppRuns extends Context.Service<
  AppRuns,
  {
    /**
     * Starts the confirmed command in the user's folder. It returns once the process started. The run
     * goes on until `stop`, its own end, or the daemon's end.
     */
    readonly start: (
      project: ProjectId,
    ) => Effect.Effect<
      void,
      ProjectNotFound | NoConfirmedAppRunCommand | AppAlreadyRunning | StateError
    >
    /** Stops the command and every process that it started. Nothing happens when no run is on. */
    readonly stop: (project: ProjectId) => Effect.Effect<void>
    readonly statusOf: (project: ProjectId) => Effect.Effect<AppRunStatus>
    /**
     * What the app printed: first the end of what the last run printed (at most `MAX_OUTPUT_BYTES`),
     * then, while it runs, each new piece. It ends with the run. After the run ended, it gives that end
     * and ends, so the user can read why a run failed. The output of a run stays until the next start.
     */
    readonly watchOutput: (project: ProjectId) => Stream.Stream<AppRunOutput>
  }
>()("@agent-os/daemon/project/AppRuns") {}
