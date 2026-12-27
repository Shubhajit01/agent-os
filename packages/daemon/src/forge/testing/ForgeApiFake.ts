import type {
  FailedCheckLog,
  LatestReview,
  PullRequestText,
  RequiredCheck,
  TaskPr,
} from "@agent-os/domain"
import { Effect, Layer, Option, Redacted } from "effect"
import {
  ForgeApi,
  ForgeApiError,
  type PullRequestFactsFromForge,
  type RepoRef,
} from "../ForgeApi.ts"

/** One PR of the fake forge: the facts that `readPullRequestFacts` gives, and how it was opened. */
export type FakePullRequest = Omit<PullRequestFactsFromForge, "branchHead"> & {
  readonly url: string
  readonly base: string
  readonly branch: string
  readonly text: PullRequestText
}

/**
 * An in-memory forge for tests: PRs and branch heads that a test changes as a person or CI would
 * (`mergeAsPerson`, `setRequiredChecks`, `addReview`, ...). `calls` lists each `ForgeApi` call.
 * `failNextCall` makes the next call of an operation fail. `beforeNextCall` runs something, such
 * as a change in the store, while the next call of an operation is on its way.
 */
export class FakeForge {
  readonly pullRequests = new Map<number, FakePullRequest>()
  readonly branchHeads = new Map<string, string>()
  readonly calls: Array<string> = []
  /** By the name of the check. */
  readonly logsOfFailedChecks = new Map<string, string>()
  private readonly failures = new Map<string, ForgeApiError>()
  private readonly effectsBeforeNextCall = new Map<string, Effect.Effect<void>>()

  pushBranch(branch: string, head: string) {
    this.branchHeads.set(branch, head)
    for (const pullRequest of this.pullRequests.values()) {
      if (pullRequest.branch === branch && pullRequest.state === "open") {
        this.changePullRequest(pullRequest.number, { pullRequestHead: head, requiredChecks: [] })
      }
    }
  }

  changePullRequest(number: number, facts: Partial<FakePullRequest>) {
    const pullRequest = this.pullRequestNumbered(number)
    this.pullRequests.set(number, { ...pullRequest, ...facts })
  }

  setRequiredChecks(number: number, requiredChecks: ReadonlyArray<RequiredCheck>) {
    this.changePullRequest(number, { requiredChecks })
  }

  addReview(number: number, review: LatestReview) {
    const others = this.pullRequestNumbered(number).latestReviews.filter(
      (earlier) => earlier.reviewer !== review.reviewer,
    )
    this.changePullRequest(number, { latestReviews: [...others, review] })
  }

  mergeAsPerson(number: number) {
    this.mergeOpenPullRequest(number)
  }

  closeAsPerson(number: number) {
    this.changePullRequest(number, { state: "closed" })
  }

  failNextCall(operation: string, reason = "the forge is down", retryable = true) {
    this.failures.set(operation, new ForgeApiError({ operation, reason, retryable }))
  }

  beforeNextCall(operation: string, effect: Effect.Effect<void>) {
    this.effectsBeforeNextCall.set(operation, effect)
  }

  pullRequestNumbered(number: number): FakePullRequest {
    const pullRequest = this.pullRequests.get(number)
    if (pullRequest === undefined) throw new Error(`the fake forge has no PR ${number}`)
    return pullRequest
  }

  /**
   * Records the call and runs what `beforeNextCall` gave for it; fails it when `failNextCall`
   * named the operation.
   */
  recordCall(operation: string, details: string): Effect.Effect<void, ForgeApiError> {
    this.calls.push(`${operation} ${details}`)
    const effectBeforeCall = this.effectsBeforeNextCall.get(operation) ?? Effect.void
    this.effectsBeforeNextCall.delete(operation)
    const failure = this.failures.get(operation)
    if (failure === undefined) return effectBeforeCall
    this.failures.delete(operation)
    return Effect.andThen(effectBeforeCall, Effect.fail(failure))
  }

  mergeOpenPullRequest(number: number) {
    const pullRequest = this.pullRequestNumbered(number)
    this.changePullRequest(number, {
      state: "merged",
      mergeCommit: `squash-of-${pullRequest.pullRequestHead}`,
    })
    this.branchHeads.delete(pullRequest.branch)
  }
}

const refused = (operation: string, reason: string) =>
  Effect.fail(new ForgeApiError({ operation, reason, retryable: false }))

const linkOf = (pullRequest: FakePullRequest): TaskPr => ({
  number: pullRequest.number,
  url: pullRequest.url,
})

/** `ForgeApi` on a `FakeForge`. The repo is not checked: the fake holds one repo. */
export const forgeApiFake = (forge: FakeForge) =>
  Layer.succeed(ForgeApi, {
    provider: "gitea",
    getRepo: () => Effect.die("the fake forge has no repos"),
    createRepo: () => Effect.die("the fake forge has no repos"),
    gitAuth: Effect.succeed({ username: "agent-os", password: Redacted.make("t") }),

    findPullRequestByBranch: (_repo: RepoRef, { base, branch }) =>
      Effect.as(
        forge.recordCall("findPullRequestByBranch", branch),
        Option.map(
          Option.fromNullishOr(
            [...forge.pullRequests.values()].find(
              (pullRequest) => pullRequest.base === base && pullRequest.branch === branch,
            ),
          ),
          linkOf,
        ),
      ),

    openPullRequest: (_repo, { base, branch, text }) =>
      Effect.gen(function* () {
        yield* forge.recordCall("openPullRequest", branch)
        const head = forge.branchHeads.get(branch)
        if (head === undefined) return yield* refused("openPullRequest", `no branch ${branch}`)
        const number = forge.pullRequests.size + 1
        const pullRequest: FakePullRequest = {
          number,
          url: `http://forge.test/agent-os/repo/pulls/${number}`,
          base,
          branch,
          text,
          state: "open",
          pullRequestHead: head,
          mergesWithoutConflict: true,
          behindBaseBranch: false,
          requiredChecks: [],
          latestReviews: [],
        }
        forge.pullRequests.set(number, pullRequest)
        return linkOf(pullRequest)
      }),

    readPullRequestFacts: (_repo, { number, branch }) =>
      Effect.gen(function* () {
        yield* forge.recordCall("readPullRequestFacts", String(number))
        const {
          url: _url,
          base: _base,
          branch: _branch,
          text: _text,
          ...facts
        } = forge.pullRequestNumbered(number)
        return { ...facts, branchHead: forge.branchHeads.get(branch) ?? facts.pullRequestHead }
      }),

    readLogsOfFailedChecks: (_repo, { commit, checks }) =>
      Effect.as(
        forge.recordCall("readLogsOfFailedChecks", commit),
        checks.flatMap((check): ReadonlyArray<FailedCheckLog> => {
          const lastLines = forge.logsOfFailedChecks.get(check)
          return lastLines === undefined ? [] : [{ check, lastLines }]
        }),
      ),

    squashMergePullRequest: (_repo, { number, expectedHead, text }) =>
      Effect.gen(function* () {
        yield* forge.recordCall("squashMergePullRequest", `${number} ${text.title}`)
        const pullRequest = forge.pullRequestNumbered(number)
        if (pullRequest.state !== "open")
          return yield* refused("squashMergePullRequest", "not open")
        if (pullRequest.pullRequestHead !== expectedHead) {
          return yield* refused("squashMergePullRequest", "the head moved")
        }
        if (!pullRequest.mergesWithoutConflict) {
          return yield* refused("squashMergePullRequest", "a merge conflict")
        }
        forge.mergeOpenPullRequest(number)
      }),

    closePullRequest: (_repo, { number, comment }) =>
      Effect.gen(function* () {
        yield* forge.recordCall("closePullRequest", `${number} ${comment}`)
        if (forge.pullRequestNumbered(number).state !== "open") {
          return yield* refused("closePullRequest", "not open")
        }
        forge.changePullRequest(number, { state: "closed" })
      }),

    reopenPullRequest: (_repo, number) =>
      Effect.gen(function* () {
        yield* forge.recordCall("reopenPullRequest", String(number))
        if (forge.pullRequestNumbered(number).state === "merged") {
          return yield* refused("reopenPullRequest", "merged")
        }
        forge.changePullRequest(number, { state: "open" })
      }),

    rebasePullRequestBranchOnBase: (_repo, number) =>
      Effect.gen(function* () {
        yield* forge.recordCall("rebasePullRequestBranchOnBase", String(number))
        const pullRequest = forge.pullRequestNumbered(number)
        if (pullRequest.state !== "open" || !pullRequest.mergesWithoutConflict) {
          return yield* refused("rebasePullRequestBranchOnBase", "cannot rebase")
        }
        forge.pushBranch(pullRequest.branch, `${pullRequest.pullRequestHead}-rebased`)
        forge.changePullRequest(number, { behindBaseBranch: false })
      }),
  })
