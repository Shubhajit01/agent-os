import type {
  MissingMergedCode,
  ProjectWithMergedCodeToGet,
} from "../api/projects-with-merged-code-to-get.ts"

/** "3 merged changes of take are not in your folder yet." */
export const missingMergedCodeText = ({ project, missing }: ProjectWithMergedCodeToGet): string =>
  missing.missingCommitCount === 1
    ? `1 merged change of ${project.name} is not in your folder yet.`
    : `${missing.missingCommitCount} merged changes of ${project.name} are not in your folder yet.`

/** What the user does first, when a press cannot get the code. */
export interface StepBeforeMergedCode {
  readonly reason: string
  readonly command: string
}

export const stepBeforeMergedCodeOf = (
  missing: MissingMergedCode,
): StepBeforeMergedCode | undefined => {
  switch (missing._tag) {
    case "ReadyToGet":
      return undefined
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
  }
}
