import type { FolderListing, FolderUse } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/**
 * What the repo picker shows for a folder: the first page of its folders and the projects of this
 * device by path (a folder that is already a project cannot be opened); or why it cannot read them.
 */
export type FolderListingResult =
  | {
      readonly _tag: "Listed"
      readonly listing: FolderListing
      readonly projectsByPath: ReadonlyMap<string, typeof ProjectSummary.Type>
    }
  | { readonly _tag: "NotReadable"; readonly reason: string }

/** The first page of the folders in `folder` (`~` is the home folder). Read it under `Loading`. */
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

/** What the open folder could become, from `project.folderUse`, or why it cannot tell. */
export type OpenFolderUseResult =
  | { readonly _tag: "Checked"; readonly use: FolderUse }
  | { readonly _tag: "NotChecked"; readonly reason: string }

/**
 * What "Add a project" can do with the open folder (absolute `path`). Its own load, so a slow
 * check of a big folder never holds the list. Read it under `Loading`.
 */
export function createOpenFolderUse(path: Accessor<string>): Accessor<OpenFolderUseResult> {
  const daemon = useDaemonClient()
  return createMemo(() =>
    askDaemon(
      Effect.match(daemon["project.folderUse"]({ path: path() }), {
        onSuccess: (use): OpenFolderUseResult => ({ _tag: "Checked", use }),
        onFailure: (error): OpenFolderUseResult => ({
          _tag: "NotChecked",
          reason: daemonErrorMessage(error),
        }),
      }),
    ),
  )
}
