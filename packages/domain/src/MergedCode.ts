import { Schema } from "effect"

/** How many commits of the forge's base branch the user's folder does not have. */
const missingCommitCount = Schema.Int

/**
 * Whether the user's project folder has the code that is merged on the forge, and what "Get merged
 * code" can do, from `project.mergedCodeStatus`. Agents work in their own folders and merge on the
 * forge, so the user's folder changes only when the user asks for it.
 */
export const MergedCodeStatus = Schema.Union([
  /** The folder has all merged code. */
  Schema.TaggedStruct("InFolder", {}),
  /** The open branch only has to move forward: "Get merged code" does it. */
  Schema.TaggedStruct("ReadyToGet", { missingCommitCount }),
  /** The folder has another branch open (none at a detached `HEAD`), which stays as it is. */
  Schema.TaggedStruct("AnotherBranchIsOpen", {
    missingCommitCount,
    baseBranch: Schema.String,
    openBranch: Schema.optionalKey(Schema.String),
  }),
  /** The user has commits that the forge does not have: only the user can merge the two. */
  Schema.TaggedStruct("FolderHasItsOwnCommits", {
    missingCommitCount,
    /** The branch with the merged code, for `git merge`, such as `agent-os/main`. */
    mergedCodeBranch: Schema.String,
  }),
])
export type MergedCodeStatus = typeof MergedCodeStatus.Type
