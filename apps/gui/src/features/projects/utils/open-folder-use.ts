import type { FolderListing } from "@agent-os/domain"

/** What "Add a project" can do with the open folder of the picker. */
export type OpenFolderUse =
  | { readonly _tag: "AlreadyAProject" }
  | { readonly _tag: "UsingTheRepository" }
  | { readonly _tag: "MakingItARepository" }
  | { readonly _tag: "InsideRepository"; readonly repository: string }
  | { readonly _tag: "HoldsRepositories" }

/**
 * The use of the open folder: a repository is used as it is, a plain folder becomes one. A folder
 * inside a repository, or one with repositories in it, cannot become one, as the daemon also says.
 */
export const openFolderUse = (
  listing: FolderListing,
  projectPaths: ReadonlySet<string>,
): OpenFolderUse => {
  if (projectPaths.has(listing.path)) return { _tag: "AlreadyAProject" }
  if (listing.isGitRepo) return { _tag: "UsingTheRepository" }
  if (listing.insideRepository !== undefined)
    return { _tag: "InsideRepository", repository: listing.insideRepository }
  if (listing.folders.some((folder) => folder.isGitRepo)) return { _tag: "HoldsRepositories" }
  return { _tag: "MakingItARepository" }
}
