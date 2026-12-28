import type {
  AppRunCommandState,
  ProjectCommand,
  ProjectId,
  ProjectNotFound,
} from "@agent-os/domain"
import { Context, type Effect, type Option } from "effect"
import type { StateError } from "../state/index.ts"

/**
 * The command that starts the app of each project, for the Run button (docs/plans/run-the-app.md).
 * Found by code in the files of the user's folder, never by an agent, and kept apart from the
 * install and checks of the tasks (`CommandsOfProjects`): a yes to one is no yes to the other.
 */
export class AppRunCommands extends Context.Service<
  AppRunCommands,
  {
    /**
     * The confirmed command, or the one that the files of the user's folder suggest. The files are read
     * each time, so a command that merged code brings shows the Run button.
     */
    readonly commandStateOf: (
      project: ProjectId,
    ) => Effect.Effect<AppRunCommandState, ProjectNotFound | StateError>
    /** The user's yes to `command`. It replaces the command confirmed before. */
    readonly confirm: (
      project: ProjectId,
      command: ProjectCommand,
    ) => Effect.Effect<void, ProjectNotFound | StateError>
    /** Removes the confirmed command: the files of the user's folder suggest one again, or none. */
    readonly forgetConfirmed: (project: ProjectId) => Effect.Effect<void, StateError>
    /** `None` until the user confirmed: then no run can start. */
    readonly confirmedCommandOf: (
      project: ProjectId,
    ) => Effect.Effect<Option.Option<ProjectCommand>, StateError>
  }
>()("@agent-os/daemon/project/AppRunCommands") {}
