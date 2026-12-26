import type { FolderEntry, FolderListing } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/** Where loading the next page of folders is. */
export type NextFolderPageState =
  | { readonly _tag: "WaitingForTheUserToScroll" }
  | { readonly _tag: "LoadingNextPage" }
  | { readonly _tag: "NextPageFailed" }
  | { readonly _tag: "AllFoldersShown" }

export interface MoreFolderPages {
  /** The folders of the first page and of every page loaded after it, by name. */
  readonly folders: Accessor<ReadonlyArray<typeof FolderEntry.Type>>
  readonly nextPageState: Accessor<NextFolderPageState>
  /** Asks for the next page, once: the list calls it when the user scrolls near its end. */
  readonly loadNextPage: () => void
}

interface PagesAfterTheFirst {
  readonly firstPage: FolderListing
  readonly path: string
  readonly folders: ReadonlyArray<typeof FolderEntry.Type>
  readonly nextPageAfter: string | undefined
  readonly loading: "Idle" | "Loading" | "Failed"
}

/**
 * The pages of folders after `firstPage`, loaded one by one as the user scrolls. A new first page
 * (another folder, or the same one loaded again) starts again from there.
 */
export function createMoreFolderPages(firstPage: Accessor<FolderListing>): MoreFolderPages {
  const daemon = useDaemonClient()
  const [pagesAfterTheFirst, setPagesAfterTheFirst] = createSignal<PagesAfterTheFirst>()
  const pagesOfTheOpenFolder = (): PagesAfterTheFirst => {
    const first = firstPage()
    const loaded = pagesAfterTheFirst()
    return loaded?.firstPage === first
      ? loaded
      : {
          firstPage: first,
          path: first.path,
          folders: [],
          nextPageAfter: first.nextPageAfter,
          loading: "Idle",
        }
  }
  const nextPageState = (): NextFolderPageState => {
    const pages = pagesOfTheOpenFolder()
    if (pages.loading === "Loading") return { _tag: "LoadingNextPage" }
    if (pages.loading === "Failed") return { _tag: "NextPageFailed" }
    if (pages.nextPageAfter === undefined) return { _tag: "AllFoldersShown" }
    return { _tag: "WaitingForTheUserToScroll" }
  }
  const loadNextPage = () => {
    const pages = pagesOfTheOpenFolder()
    const after = pages.nextPageAfter
    if (after === undefined || pages.loading === "Loading") return
    setPagesAfterTheFirst({ ...pages, loading: "Loading" })
    const stillTheSameFolder = (current: PagesAfterTheFirst | undefined) =>
      current?.firstPage === pages.firstPage
    void askDaemon(
      Effect.match(daemon["device.listFolders"]({ path: pages.path, after }), {
        onSuccess: (page) =>
          setPagesAfterTheFirst((current) =>
            stillTheSameFolder(current)
              ? {
                  ...pages,
                  folders: [...pages.folders, ...page.folders],
                  nextPageAfter: page.nextPageAfter,
                  loading: "Idle",
                }
              : current,
          ),
        onFailure: () =>
          setPagesAfterTheFirst((current) =>
            stillTheSameFolder(current) ? { ...pages, loading: "Failed" } : current,
          ),
      }),
    )
  }
  return {
    folders: () => [...firstPage().folders, ...pagesOfTheOpenFolder().folders],
    nextPageState,
    loadNextPage,
  }
}
