import { describe, expect, test } from "bun:test"
import { missingMergedCodeText, stepBeforeMergedCodeOf } from "./merged-code-words.ts"

describe("merged code in words", () => {
  test("how many merged changes the folder misses", () => {
    const textFor = (missingCommitCount: number) =>
      missingMergedCodeText({ _tag: "GitDidNotMoveFolder", missingCommitCount, reason: "" })
    expect(textFor(1)).toBe("1 merged change is not in your folder yet.")
    expect(textFor(3)).toBe("3 merged changes are not in your folder yet.")
  })

  test("the step for the user, with a git command when one helps", () => {
    expect(
      stepBeforeMergedCodeOf({
        _tag: "GitDidNotMoveFolder",
        missingCommitCount: 1,
        reason: "README.md is in the way.",
      }),
    ).toEqual({ reason: "README.md is in the way." })
    expect(
      stepBeforeMergedCodeOf({
        _tag: "AnotherBranchIsOpen",
        missingCommitCount: 1,
        baseBranch: "main",
        openBranch: "idea",
      }),
    ).toEqual({
      reason: "Your folder has the branch idea open. Open main to get the merged code:",
      command: "git switch main",
    })
    expect(
      stepBeforeMergedCodeOf({
        _tag: "FolderHasItsOwnCommits",
        missingCommitCount: 1,
        mergedCodeBranch: "agent-os/forge/main",
      }).command,
    ).toBe("git merge agent-os/forge/main")
  })
})
