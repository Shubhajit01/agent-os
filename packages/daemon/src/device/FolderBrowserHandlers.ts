import { DeviceRpcs, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { FolderBrowser } from "./FolderBrowser.ts"

/** Handlers for `DeviceRpcs`: the repo picker of the GUI (docs/gui.md). Transport-free. */
export const FolderBrowserHandlersLive = DeviceRpcs.toLayer(
  Effect.gen(function* () {
    const folderBrowser = yield* FolderBrowser
    return {
      "device.listFolders": ({ path, after }) =>
        folderBrowser
          .listFolders(path, after)
          .pipe(Effect.mapError((error) => toApiError(error, "named"))),
    }
  }),
)
