import type { MissingMergedCode } from "../api/missing-merged-code.ts"

/** "3 merged changes are not in your folder yet." */
export const missingMergedCodeText = ({
  missingCommitCount,
}: MissingMergedCode["status"]): string =>
  missingCommitCount === 1
    ? "1 merged change is not in your folder yet."
    : `${missingCommitCount} merged changes are not in your folder yet.`

/** What the user does first, when Agent OS could not get the code. */
export interface StepBeforeMergedCode {
  readonly reason: string
  readonly command?: string
}

export const stepBeforeMergedCodeOf = (
  missing: MissingMergedCode["status"],
): StepBeforeMergedCode => {
  switch (missing._tag) {
    case "AnotherBranchIsOpen":
      return {
        reason:
          missing.openBranch === undefined
            ? `Your folder has no branch open. Open ${missing.baseBranch} to get the merged code:`
            : `Your folder has the branch ${missing.openBranch} open. Open ${missing.baseBranch} to get the merged code:`,
        command: `git switch ${missing.baseBranch}`,
      }
    case "FolderHasItsOwnCommits":
      return {
        reason: "Your folder has commits of your own. Merge the two in your folder:",
        command: `git merge ${missing.mergedCodeBranch}`,
      }
    case "GitDidNotMoveFolder":
      return { reason: missing.reason }
  }
}
