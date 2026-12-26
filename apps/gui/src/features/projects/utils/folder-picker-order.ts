/** One folder of the path that the folder picker shows: its name, and the path it opens. */
export interface FolderPathCrumb {
  readonly name: string
  readonly path: string
}

/** How many folders at the end of the path the picker names; the ones before become `…`. */
const SHOWN_CRUMB_COUNT = 3

/**
 * The folders of an absolute path, from the top: `/home/ana/code` gives `/`, `home`, `ana`,
 * `code`. A long path keeps its last `SHOWN_CRUMB_COUNT` folders, after one `…` crumb that opens
 * the folder above them.
 */
export const folderPathCrumbs = (path: string): ReadonlyArray<FolderPathCrumb> => {
  const names = path.split("/").filter((name) => name !== "")
  const crumbs: Array<FolderPathCrumb> = [{ name: "/", path: "/" }]
  names.forEach((name, index) => {
    crumbs.push({ name, path: `/${names.slice(0, index + 1).join("/")}` })
  })
  if (crumbs.length <= SHOWN_CRUMB_COUNT + 1) return crumbs
  const shown = crumbs.slice(-SHOWN_CRUMB_COUNT)
  const hiddenParent = crumbs[crumbs.length - SHOWN_CRUMB_COUNT - 1]
  return hiddenParent === undefined ? shown : [{ name: "…", path: hiddenParent.path }, ...shown]
}

/** The folders with git repositories first, each group in the order it came. */
export const foldersWithRepositoriesFirst = <Folder extends { readonly isGitRepo: boolean }>(
  folders: ReadonlyArray<Folder>,
): ReadonlyArray<Folder> => [
  ...folders.filter((folder) => folder.isGitRepo),
  ...folders.filter((folder) => !folder.isGitRepo),
]
