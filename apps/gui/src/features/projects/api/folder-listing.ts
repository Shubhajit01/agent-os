import type { FolderListing } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/**
 * What the repo picker shows for a folder: its folders and the projects of this device by path
 * (a folder that is already a project cannot be added again), or why it cannot read them.
 */
export type FolderListingResult =
  | {
      readonly _tag: "Listed"
      readonly listing: FolderListing
      readonly projectsByPath: ReadonlyMap<string, typeof ProjectSummary.Type>
    }
  | { readonly _tag: "NotReadable"; readonly reason: string }

/** The folders in `folder` (`~` is the home folder), from `device.listFolders`. Read it under `Loading`. */
export function createFolderListing(folder: Accessor<string>): Accessor<FolderListingResult> {
  const daemon = useDaemonClient()
  return createMemo(() =>
    askDaemon(
      Effect.match(
        Effect.all(
          {
            listing: daemon["device.listFolders"]({ path: folder() }),
            projects: daemon["project.list"](),
          },
          { concurrency: "unbounded" },
        ),
        {
          onSuccess: ({ listing, projects }): FolderListingResult => ({
            _tag: "Listed",
            listing,
            projectsByPath: new Map(projects.map((project) => [project.path, project])),
          }),
          onFailure: (error): FolderListingResult => ({
            _tag: "NotReadable",
            reason: daemonErrorMessage(error),
          }),
        },
      ),
    ),
  )
}
