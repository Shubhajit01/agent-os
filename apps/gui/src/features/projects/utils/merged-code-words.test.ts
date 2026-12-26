import { describe, expect, test } from "bun:test"
import type { ProjectWithMergedCodeToGet } from "../api/projects-with-merged-code-to-get.ts"
import { missingMergedCodeText, stepBeforeMergedCodeOf } from "./merged-code-words.ts"

const project = { name: "take" } as ProjectWithMergedCodeToGet["project"]

describe("merged code in words", () => {
  test("how many merged changes the folder misses", () => {
    const textFor = (missingCommitCount: number) =>
      missingMergedCodeText({ project, missing: { _tag: "ReadyToGet", missingCommitCount } })
    expect(textFor(1)).toBe("1 merged change of take is not in your folder yet.")
    expect(textFor(3)).toBe("3 merged changes of take are not in your folder yet.")
  })

  test("a step for the user only when a press cannot get the code", () => {
    expect(stepBeforeMergedCodeOf({ _tag: "ReadyToGet", missingCommitCount: 1 })).toBeUndefined()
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
        mergedCodeBranch: "agent-os/main",
      })?.command,
    ).toBe("git merge agent-os/main")
  })
})
