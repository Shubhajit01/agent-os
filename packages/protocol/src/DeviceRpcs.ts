import { FolderListing } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// The repo picker of "Add a project" in the GUI. Handlers: the `device` feature (`FolderBrowserHandlers`).

export const DeviceRpcs = RpcGroup.make(
  /**
   * Read-only: one page of the folders in `path`, by name, and which of them are git repos. No
   * files, no hidden folders. `after` is the `nextPageAfter` of the page before.
   */
  Rpc.make("device.listFolders", {
    payload: { path: Schema.String, after: Schema.optionalKey(Schema.String) },
    success: FolderListing,
    error: ApiError,
  }),
)
