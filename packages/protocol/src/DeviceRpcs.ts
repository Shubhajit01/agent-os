import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// The repo picker of "Add a project" in the GUI. Handlers: the `device` feature. Not served yet.

/** One folder in the repo picker. */
export const FolderEntry = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  isGitRepo: Schema.Boolean,
})

export const FolderListing = Schema.Struct({
  /** The absolute path that was listed. */
  path: Schema.String,
  /** Not set at the root of the file system. */
  parent: Schema.optionalKey(Schema.String),
  folders: Schema.Array(FolderEntry),
})

export const DeviceRpcs = RpcGroup.make(
  /** Read-only: the folders in `path` and which of them are git repos. No files, no hidden folders. */
  Rpc.make("device.listFolders", {
    payload: { path: Schema.String },
    success: FolderListing,
    error: ApiError,
  }),
)
