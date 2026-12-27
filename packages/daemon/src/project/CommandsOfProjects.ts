import type {
  ProjectCommands,
  ProjectCommandsState,
  ProjectId,
  ProjectNotFound,
} from "@agent-os/domain"
import { Context, type Effect, type Option } from "effect"
import type { StateError } from "../state/index.ts"

/**
 * The install command and the checks that the daemon runs for the tasks of each project
 * (docs/execution.md, D13). What runs is only what the user confirmed: the commands come from the
 * state database, never from a work tree, where an agent could change them.
 */
export class CommandsOfProjects extends Context.Service<
  CommandsOfProjects,
  {
    /** The confirmed commands, or the ones that the files of the user's folder suggest. */
    readonly stateOf: (
      project: ProjectId,
    ) => Effect.Effect<ProjectCommandsState, ProjectNotFound | StateError>
    /** Replaces the commands that were confirmed before. Used from the next attempt on. */
    readonly confirm: (
      project: ProjectId,
      commands: ProjectCommands,
    ) => Effect.Effect<void, ProjectNotFound | StateError>
    /** `None` until the user confirmed: then the daemon runs no command. */
    readonly confirmedCommandsOf: (
      project: ProjectId,
    ) => Effect.Effect<Option.Option<ProjectCommands>, StateError>
  }
>()("@agent-os/daemon/project/CommandsOfProjects") {}
