import type { FolderListing, FolderUse } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/**
 * What the repo picker shows for a folder: its folders, the projects of this device by path (a
 * folder that is already a project cannot be opened), and what "Add a project" can do with the
 * folder itself; or why it cannot read them.
 */
export type FolderListingResult =
  | {
      readonly _tag: "Listed"
      readonly listing: FolderListing
      readonly projectsByPath: ReadonlyMap<string, typeof ProjectSummary.Type>
      readonly openFolderUse: FolderUse
    }
  | { readonly _tag: "NotReadable"; readonly reason: string }

/** The folders in `folder` (`~` is the home folder), from `device.listFolders`. Read it under `Loading`. */
export function createFolderListing(folder: Accessor<string>): Accessor<FolderListingResult> {
  const daemon = useDaemonClient()
  const listingWithProjectsAndUse = (requested: string) =>
    Effect.gen(function* () {
      const listing = yield* daemon["device.listFolders"]({ path: requested })
      const { projects, openFolderUse } = yield* Effect.all(
        {
          projects: daemon["project.list"](),
          openFolderUse: daemon["project.folderUse"]({ path: listing.path }),
        },
        { concurrency: "unbounded" },
      )
      return { listing, projects, openFolderUse }
    })
  return createMemo(() =>
    askDaemon(
      Effect.match(listingWithProjectsAndUse(folder()), {
        onSuccess: ({ listing, projects, openFolderUse }): FolderListingResult => ({
          _tag: "Listed",
          listing,
          openFolderUse,
          projectsByPath: new Map(projects.map((project) => [project.path, project])),
        }),
        onFailure: (error): FolderListingResult => ({
          _tag: "NotReadable",
          reason: daemonErrorMessage(error),
        }),
      }),
    ),
  )
}
