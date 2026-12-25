import type { FolderListing } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/** What the repo picker shows for a folder: its folders, or why it cannot read them. */
export type FolderListingResult =
  | { readonly _tag: "Listed"; readonly listing: FolderListing }
  | { readonly _tag: "NotReadable"; readonly reason: string }

/** The folders in `folder` (`~` is the home folder), from `device.listFolders`. Read it under `Loading`. */
export function createFolderListing(folder: Accessor<string>): Accessor<FolderListingResult> {
  const daemon = useDaemonClient()
  return createMemo(() =>
    askDaemon(
      Effect.match(daemon["device.listFolders"]({ path: folder() }), {
        onSuccess: (listing): FolderListingResult => ({ _tag: "Listed", listing }),
        onFailure: (error): FolderListingResult => ({
          _tag: "NotReadable",
          reason: daemonErrorMessage(error),
        }),
      }),
    ),
  )
}
