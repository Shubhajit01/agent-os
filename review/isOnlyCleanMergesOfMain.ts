const isMergeOfMainWithoutOwnChanges = async (
  repositoryFolder: string,
  tree: string,
  branchParent: string,
  mainParent: string,
): Promise<boolean> => {
  const mainParentIsOnMain =
    await Bun.$`git -C ${repositoryFolder} merge-base --is-ancestor ${mainParent} origin/main`
      .quiet()
      .nothrow()
  if (mainParentIsOnMain.exitCode !== 0) return false
  const automaticMerge =
    await Bun.$`git -C ${repositoryFolder} merge-tree --write-tree ${branchParent} ${mainParent}`
      .quiet()
      .nothrow()
  return automaticMerge.exitCode === 0 && automaticMerge.stdout.toString().trim() === tree
}

/**
 * True when each commit after `reviewedCommit` only merges main, with no conflict and no own
 * change. Such commits need no new review.
 */
export const isOnlyCleanMergesOfMain = async (
  repositoryFolder: string,
  reviewedCommit: string,
  latestCommit: string,
): Promise<boolean> => {
  let commit = latestCommit
  while (commit !== reviewedCommit) {
    const shown = await Bun.$`git -C ${repositoryFolder} show -s --format=${"%T %P"} ${commit}`
      .quiet()
      .nothrow()
    const [tree, branchParent, mainParent, ...otherParents] = shown.stdout
      .toString()
      .trim()
      .split(" ")
    if (
      shown.exitCode !== 0 ||
      tree === undefined ||
      branchParent === undefined ||
      mainParent === undefined ||
      otherParents.length > 0 ||
      !(await isMergeOfMainWithoutOwnChanges(repositoryFolder, tree, branchParent, mainParent))
    )
      return false
    commit = branchParent
  }
  return true
}
