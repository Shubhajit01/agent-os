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
     * One page (`FOLDER_PAGE_SIZE`) of the folders in `path`, by name, with `isGitRepo` when the
     * folder has a `.git` entry; the page starts after the name `after`. No files and no hidden
     * folders (a name that starts with a dot). It looks at each entry only up to the end of the
     * page, so a folder with many entries answers fast. A relative path or `~` starts at the
     * user's home folder; the answer always has the absolute path.
     */
    readonly listFolders: (
      path: string,
      after?: string,
    ) => Effect.Effect<FolderListing, FolderNotReadable>
  }
>()("@agent-os/daemon/device/FolderBrowser") {}
