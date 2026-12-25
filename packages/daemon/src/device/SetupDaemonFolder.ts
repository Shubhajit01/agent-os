import { Context, type Effect, Schema } from "effect"

export class SetupDaemonFolderNotPrivate extends Schema.TaggedError<SetupDaemonFolderNotPrivate>()(
  "SetupDaemonFolderNotPrivate",
  { path: Schema.String },
) {
  override get message() {
    return `${this.path} is not a private folder of this user (owner and mode 0700). Remove it and try again.`
  }
}

/**
 * Where a daemon in setup mode keeps its socket and pid lock before the home folder exists (D7):
 * a folder in the OS temp folder whose name has this OS user's id (so users on one machine never
 * share it), owned by this user, mode 0700. It is the one write that
 * comes before consent, and it is outside the user's home.
 */
export class SetupDaemonFolder extends Context.Service<
  SetupDaemonFolder,
  {
    /** The folder's path. Pure: touches no file. The CLI finds the setup daemon's socket here. */
    readonly path: string
    /**
     * Makes the folder (mode 0700) when it is not there. A folder that is there must be a folder
     * (not a link), owned by this user, with mode 0700; else `SetupDaemonFolderNotPrivate`, and
     * the setup daemon does not start.
     */
    readonly prepare: Effect.Effect<void, SetupDaemonFolderNotPrivate>
  }
>()("@agent-os/daemon/device/SetupDaemonFolder") {}
