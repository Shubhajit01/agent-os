import type { FolderListing } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"

/** The path is not a folder this OS user can read. */
export class FolderNotReadable extends Schema.TaggedError<FolderNotReadable>()(
  "FolderNotReadable",
  { path: Schema.String },
) {}

/**
 * The repo picker of "Add a project" (docs/plans/local-gui.md, D8). Read-only: it never writes,
 * and it never reads a file's content. Live Layer: `FolderBrowserLive` (Effect `FileSystem`).
 */
export class FolderBrowser extends Context.Service<
  FolderBrowser,
  {
    /**
     * The folders in `path`, by name, with `isGitRepo` when the folder has a `.git` entry. No
     * files and no hidden folders (a name that starts with a dot). A relative path or `~` starts
     * at the user's home folder; the answer always has the absolute path.
     */
    readonly listFolders: (path: string) => Effect.Effect<FolderListing, FolderNotReadable>
  }
>()("@agent-os/daemon/device/FolderBrowser") {}
