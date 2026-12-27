import { Schema } from "effect"

/** How many commits of the forge's base branch the user's folder does not have. */
const missingCommitCount = Schema.Int

/**
 * Whether the user's project folder has the code that is merged on the forge, from
 * `project.getMergedCode`. Agents work in their own folders and merge on the forge; then Agent OS
 * moves the user's folder forward. Each status but `InFolder` says why it could not.
 */
export const MergedCodeStatus = Schema.Union([
  /** The folder has all merged code. */
  Schema.TaggedStruct("InFolder", {}),
  /** The folder has another branch open (none at a detached `HEAD`), which stays as it is. */
  Schema.TaggedStruct("AnotherBranchIsOpen", {
    missingCommitCount,
    baseBranch: Schema.String,
    openBranch: Schema.optionalKey(Schema.String),
  }),
  /** The user has commits that the forge does not have: only the user can merge the two. */
  Schema.TaggedStruct("FolderHasItsOwnCommits", {
    missingCommitCount,
    /** The branch with the merged code, for `git merge`, such as `agent-os/forge/main`. */
    mergedCodeBranch: Schema.String,
  }),
  /** Git changed nothing, such as when a file with work that is not committed is in the way. */
  Schema.TaggedStruct("GitDidNotMoveFolder", { missingCommitCount, reason: Schema.String }),
])
export type MergedCodeStatus = typeof MergedCodeStatus.Type
