import { describe, expect, test } from "bun:test"
import fc from "fast-check"
import {
  type DiscussionId,
  MergeMode,
  type MergeProblem,
  mergeProblems,
  nextReviewStep,
  PULL_REQUEST_CLOSED_NOTE,
  type PullRequestFacts,
} from "./index.ts"

const mergeableFacts: PullRequestFacts = {
  number: 7,
  state: "open",
  pullRequestHead: "abc",
  branchHead: "abc",
  mergesWithoutConflict: true,
  behindBaseBranch: false,
  requiredChecks: [{ name: "ci", state: "success" }],
  latestReviews: [{ reviewer: "ana", verdict: "approved", comments: [] }],
  openDiscussions: [],
}

const DISCUSSION = "dis_01" as DiscussionId

const anyFacts: fc.Arbitrary<PullRequestFacts> = fc.record({
  number: fc.integer({ min: 1 }),
  state: fc.constantFrom("open", "closed", "merged"),
  pullRequestHead: fc.constantFrom("a", "b"),
  branchHead: fc.constantFrom("a", "b"),
  mergesWithoutConflict: fc.boolean(),
  behindBaseBranch: fc.boolean(),
  requiredChecks: fc.array(
    fc.record({
      name: fc.string({ minLength: 1 }),
      state: fc.constantFrom("pending", "success", "failure"),
    }),
  ),
  latestReviews: fc.array(
    fc.record({
      reviewer: fc.string(),
      verdict: fc.constantFrom("approved", "changes-requested", "commented"),
      comments: fc.array(fc.string()),
    }),
  ),
  openDiscussions: fc.array(fc.constant(DISCUSSION)),
})

const tagsOf = (problems: ReadonlyArray<MergeProblem>) => problems.map((problem) => problem._tag)

describe("mergeProblems", () => {
  test("an open PR with no issue has no problem; no required check passes", () => {
    expect(mergeProblems(mergeableFacts)).toEqual([])
    expect(mergeProblems({ ...mergeableFacts, requiredChecks: [] })).toEqual([])
  })

  test("a closed PR gives only PullRequestClosed; a merged PR gives none", () => {
    const broken = {
      ...mergeableFacts,
      mergesWithoutConflict: false,
      openDiscussions: [DISCUSSION],
    }
    expect(mergeProblems({ ...broken, state: "closed" })).toEqual([{ _tag: "PullRequestClosed" }])
    expect(mergeProblems({ ...broken, state: "merged" })).toEqual([])
  })

  test("each check of M1 to M6 gives its own problem", () => {
    expect(mergeProblems({ ...mergeableFacts, branchHead: "def" })).toEqual([
      { _tag: "PullRequestHeadIsOld" },
    ])
    expect(mergeProblems({ ...mergeableFacts, mergesWithoutConflict: false })).toEqual([
      { _tag: "MergeConflict" },
    ])
    expect(mergeProblems({ ...mergeableFacts, behindBaseBranch: true })).toEqual([
      { _tag: "BehindBaseBranch" },
    ])
    expect(
      mergeProblems({
        ...mergeableFacts,
        requiredChecks: [
          { name: "lint", state: "failure" },
          { name: "test", state: "pending" },
          { name: "ci", state: "success" },
        ],
      }),
    ).toEqual([
      { _tag: "RequiredChecksFailed", checks: ["lint"] },
      { _tag: "RequiredChecksPending", checks: ["test"] },
    ])
    expect(
      mergeProblems({
        ...mergeableFacts,
        latestReviews: [
          { reviewer: "ana", verdict: "changes-requested", comments: ["rename x"] },
          { reviewer: "bo", verdict: "commented", comments: ["nice"] },
        ],
      }),
    ).toEqual([{ _tag: "ChangesRequested", comments: ["rename x"] }])
    expect(mergeProblems({ ...mergeableFacts, openDiscussions: [DISCUSSION] })).toEqual([
      { _tag: "OpenDiscussion", discussions: [DISCUSSION] },
    ])
  })

  test("a conflict hides BehindBaseBranch: the agent must fix it, a rebase cannot", () => {
    expect(
      tagsOf(
        mergeProblems({ ...mergeableFacts, mergesWithoutConflict: false, behindBaseBranch: true }),
      ),
    ).toEqual(["MergeConflict"])
  })

  test("property: no problem if and only if every check passes", () => {
    fc.assert(
      fc.property(anyFacts, (facts) => {
        const everyCheckPasses =
          facts.state === "open" &&
          facts.pullRequestHead === facts.branchHead &&
          facts.mergesWithoutConflict &&
          !facts.behindBaseBranch &&
          facts.requiredChecks.every((check) => check.state === "success") &&
          facts.latestReviews.every((review) => review.verdict !== "changes-requested") &&
          facts.openDiscussions.length === 0
        const isMergedPullRequest = facts.state === "merged"
        expect(mergeProblems(facts).length === 0).toBe(everyCheckPasses || isMergedPullRequest)
      }),
    )
  })
})

describe("nextReviewStep", () => {
  test("no problem: merge in auto mode, wait in manual mode", () => {
    expect(nextReviewStep([], "auto")).toEqual({ _tag: "MergePullRequest" })
    expect(nextReviewStep([], "manual")).toEqual({ _tag: "WaitForChange" })
  })

  test("a closed PR fails the task before anything else", () => {
    expect(
      nextReviewStep([{ _tag: "PullRequestClosed" }, { _tag: "MergeConflict" }], "auto"),
    ).toEqual({ _tag: "FailTask", note: PULL_REQUEST_CLOSED_NOTE })
  })

  test("send back: the first reason, with the details of all", () => {
    const step = nextReviewStep(
      [
        { _tag: "PullRequestHeadIsOld" },
        { _tag: "RequiredChecksFailed", checks: ["lint", "test"] },
        { _tag: "ChangesRequested", comments: ["rename x"] },
      ],
      "auto",
    )
    expect(step).toEqual({
      _tag: "SendTaskBackToAgent",
      reason: "checks-failed",
      details: "Failed checks: lint, test\n\nA reviewer asks for changes:\nrename x",
    })
    expect(nextReviewStep([{ _tag: "MergeConflict" }], "auto")).toMatchObject({
      reason: "conflict",
    })
  })

  test("behind the base branch: update the branch, even while a check is pending", () => {
    expect(
      nextReviewStep(
        [{ _tag: "BehindBaseBranch" }, { _tag: "RequiredChecksPending", checks: ["ci"] }],
        "manual",
      ),
    ).toEqual({ _tag: "UpdatePullRequestBranch" })
  })

  test("an old head, a pending check or an open discussion waits", () => {
    for (const problem of [
      { _tag: "PullRequestHeadIsOld" },
      { _tag: "RequiredChecksPending", checks: ["ci"] },
      { _tag: "OpenDiscussion", discussions: [DISCUSSION] },
    ] as const) {
      expect(nextReviewStep([problem], "auto")).toEqual({ _tag: "WaitForChange" })
    }
  })

  test("property: a merge happens only in auto mode with no problem", () => {
    fc.assert(
      fc.property(anyFacts, fc.constantFrom(...MergeMode.literals), (facts, mergeMode) => {
        const problems = mergeProblems(facts)
        const step = nextReviewStep(problems, mergeMode)
        expect(step._tag === "MergePullRequest").toBe(problems.length === 0 && mergeMode === "auto")
      }),
    )
  })
})
