import { Schema } from "effect"

// The repo picker of "Add a project" in the GUI. Sent by `device.listFolders`.

/** One folder in the repo picker. */
export const FolderEntry = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  isGitRepo: Schema.Boolean,
})

/** The most folders in one answer of `device.listFolders`; the next page starts after the last. */
export const FOLDER_PAGE_SIZE = 100

export const FolderListing = Schema.Struct({
  /** The absolute path that was listed. */
  path: Schema.String,
  /** Not set at the root of the file system. */
  parent: Schema.optionalKey(Schema.String),
  /** One page, at most `FOLDER_PAGE_SIZE` folders, by name. */
  folders: Schema.Array(FolderEntry),
  /** Set when more folders follow: ask again with `after` set to it for the next page. */
  nextPageAfter: Schema.optionalKey(Schema.String),
})
export type FolderListing = typeof FolderListing.Type

/**
 * What "Add a project" can do with a folder, from `project.folderUse`: the same rules as
 * `project.init` with `makeRepositoryAndFirstCommitIfMissing`, checked before anything is written.
 */
export const FolderUse = Schema.Union([
  /** A repository (its top folder) that is not a project yet: added as it is. */
  Schema.TaggedStruct("UsingTheRepository", { repository: Schema.String }),
  /** A plain folder: added as a new repository with a first commit of its files. */
  Schema.TaggedStruct("MakingItARepository", {}),
  /** Already a project of this device. */
  Schema.TaggedStruct("AlreadyAProject", { projectName: Schema.String }),
  /** Inside the repository `repository`, which can be added instead. */
  Schema.TaggedStruct("InsideRepository", { repository: Schema.String }),
  /** Holds other repositories (paths from the folder), so it cannot become one. */
  Schema.TaggedStruct("HoldsRepositories", { repositories: Schema.Array(Schema.String) }),
  /** More than `fileLimit` files for the first commit. */
  Schema.TaggedStruct("TooManyFiles", { fileLimit: Schema.Int }),
])
export type FolderUse = typeof FolderUse.Type
