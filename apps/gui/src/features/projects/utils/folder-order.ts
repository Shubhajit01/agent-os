/** The folders with git repositories first, each group in the order it came. */
export const foldersWithRepositoriesFirst = <Folder extends { readonly isGitRepo: boolean }>(
  folders: ReadonlyArray<Folder>,
): ReadonlyArray<Folder> => [
  ...folders.filter((folder) => folder.isGitRepo),
  ...folders.filter((folder) => !folder.isGitRepo),
]
