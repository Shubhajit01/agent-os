import { Schema } from "effect"

// The repo picker of "Add a project" in the GUI. Sent by `device.listFolders`.

/** One folder in the repo picker. */
export const FolderEntry = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  isGitRepo: Schema.Boolean,
})

export const FolderListing = Schema.Struct({
  /** The absolute path that was listed. */
  path: Schema.String,
  /** True when the listed folder itself has a `.git` entry: "Add a project" can use it as it is. */
  isGitRepo: Schema.Boolean,
  /** Not set at the root of the file system. */
  parent: Schema.optionalKey(Schema.String),
  folders: Schema.Array(FolderEntry),
})
export type FolderListing = typeof FolderListing.Type
