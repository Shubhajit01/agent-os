import {
  type FailedCheckLog,
  type LatestReview,
  MAX_OUTPUT_BYTES,
  type PullRequestState,
  type PullRequestText,
  type RequiredCheck,
  type TaskPr,
} from "@agent-os/domain"
import type { Gitea } from "@agent-os/gitea-client"
import { Duration, Effect, Layer, Option, Schedule } from "effect"
import { HttpClient } from "effect/http"
import {
  ForgeApi,
  ForgeApiError,
  type ForgeRepo,
  type PullRequestFactsFromForge,
  type RepoRef,
} from "../ForgeApi.ts"
import { ForgeConnectionStore, savedConnection } from "../ForgeConnectionStore.ts"
import { giteaClient, giteaFailure, readEndOfJobLog } from "./Gitea.ts"
import { jobOfTargetUrl, type LinkedJob, lastLinesOfJobLog } from "./giteaJobLog.ts"

/** Time limit for one HTTP call to the forge. */
export const FORGE_CALL_TIMEOUT = Duration.seconds(15)

/**
 * Gitea tests a PR for conflicts again after each push to its head or its base, in a queue. While
 * that test runs, a merge answers 405 ("Please try again later"), even when the PR said
 * `mergeable` a moment before. So a merge that gets 405 tries again, for about 5 seconds.
 */
const MERGE_RETRY_SPACING = Schedule.spaced("200 millis")
const MERGE_RETRIES_WHILE_GITEA_TESTS_FOR_CONFLICTS = 25

/** One cause often fails many jobs, and each log costs the agent tokens. */
const MAX_LOGS_OF_FAILED_CHECKS = 3

const isMergeNotAllowedNow = (e: unknown) => {
  const failure = giteaFailure(e)
  return failure._tag === "Status" && failure.status === 405
}

/**
 * A failed call in our words. Never holds a header, so never the token.
 * `retryable`: no answer, a time-out or a 5xx. A 4xx is not retryable.
 */
export const toForgeApiError = (operation: string, e: unknown): ForgeApiError => {
  const fail = (reason: string, retryable: boolean) =>
    new ForgeApiError({ operation, reason, retryable })
  const f = giteaFailure(e)
  switch (f._tag) {
    case "Timeout":
      return fail(`no answer in ${Duration.format(FORGE_CALL_TIMEOUT)}`, true)
    case "BadAnswer":
      return fail("the answer is not what Gitea sends", false)
    case "Status": {
      const refused = f.status === 401 || f.status === 403
      // Only a status the client names for the operation has its own words.
      const text = refused
        ? "the forge refused the token"
        : f.documented && f.status === 409 && operation === "createRepo"
          ? "a repo with this name exists"
          : f.documented && f.status === 422
            ? "the forge refused the input (for example a name it does not allow)"
            : `HTTP ${f.status}`
      return fail(text, f.status >= 500)
    }
    case "NoAnswer":
      return fail(`cannot reach the forge (${f.text})`, true)
    case "Other":
      return fail(f.text, true)
  }
}

/** Our `ForgeRepo` from Gitea's `Repository`. Fails when Gitea leaves out a field we need. */
export const toForgeRepo = (
  operation: string,
  r: Gitea.Repository,
): Effect.Effect<ForgeRepo, ForgeApiError> => {
  const owner = r.owner?.login
  const { name, clone_url, html_url, default_branch } = r
  if (
    owner === undefined ||
    name === undefined ||
    clone_url === undefined ||
    html_url === undefined ||
    default_branch === undefined
  ) {
    return Effect.fail(
      new ForgeApiError({ operation, reason: "Gitea left out repo fields", retryable: false }),
    )
  }
  return Effect.succeed({
    ref: { owner, name },
    cloneUrl: clone_url,
    webUrl: html_url,
    defaultBranch: default_branch,
    private: r.private ?? false,
    empty: r.empty ?? false,
  })
}

const missingField = (operation: string, field: string) =>
  new ForgeApiError({ operation, reason: `Gitea left out ${field}`, retryable: false })

/** Our `TaskPr` (number and page) from Gitea's `PullRequest`. */
export const toPullRequestLink = (
  operation: string,
  pr: Gitea.PullRequest,
): Effect.Effect<TaskPr, ForgeApiError> =>
  pr.number === undefined || pr.html_url === undefined
    ? Effect.fail(missingField(operation, "the PR number or page"))
    : Effect.succeed({ number: pr.number, url: pr.html_url })

export const pullRequestStateOf = (pr: Gitea.PullRequest): PullRequestState =>
  pr.merged === true ? "merged" : pr.state === "closed" ? "closed" : "open"

/** A Gitea status check context pattern (`*` matches any text) as a test of a context. */
const contextPatternTest = (pattern: string) => {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")
  const expression = new RegExp(`^${escaped}$`)
  return (context: string) => expression.test(context)
}

type CommitStatusState = NonNullable<Gitea.CommitStatus["status"]>

const checkStateOf = (status: CommitStatusState): RequiredCheck["state"] => {
  switch (status) {
    case "success":
    case "skipped":
      return "success"
    case "pending":
      return "pending"
    case "error":
    case "failure":
    case "warning":
      return "failure"
  }
}

/** The failed statuses that match one of the required checks (context patterns). */
const failedStatusesOf = (
  checks: ReadonlyArray<string>,
  statuses: ReadonlyArray<Gitea.CommitStatus>,
): ReadonlyArray<Gitea.CommitStatus> =>
  statuses.filter(
    ({ context, status }) =>
      context !== undefined &&
      checkStateOf(status ?? "pending") === "failure" &&
      checks.some((pattern) => contextPatternTest(pattern)(context)),
  )

/**
 * The required checks of a base branch (its status check context patterns) on a head commit.
 * A pattern with no status yet is `pending`; with several statuses, a failure wins, then pending.
 * `warning` counts as a failure: the PullRequestSync merges only on a clean result.
 */
export const requiredChecksOf = (
  contextPatterns: ReadonlyArray<string>,
  statuses: ReadonlyArray<Gitea.CommitStatus>,
): ReadonlyArray<RequiredCheck> =>
  contextPatterns.map((pattern) => {
    const matchesPattern = contextPatternTest(pattern)
    const states = statuses
      .filter((status) => status.context !== undefined && matchesPattern(status.context))
      .map((status) => checkStateOf(status.status ?? "pending"))
    const state = states.includes("failure")
      ? "failure"
      : states.length === 0 || states.includes("pending")
        ? "pending"
        : "success"
    return { name: pattern, state }
  })

const verdictOf = (state: Gitea.PullReview["state"]): LatestReview["verdict"] | undefined => {
  switch (state) {
    case "APPROVED":
      return "approved"
    case "REQUEST_CHANGES":
      return "changes-requested"
    case "COMMENT":
      return "commented"
    default:
      return undefined
  }
}

/**
 * The review that counts for each reviewer: the last approval or request for changes, else the
 * last comment. A dismissed review does not count. `comments` are the review text only; the
 * Layer adds the line comments of a request for changes.
 */
export const latestReviewsOf = (
  reviews: ReadonlyArray<Gitea.PullReview>,
): ReadonlyArray<LatestReview & { readonly reviewId: number }> => {
  const latestByReviewer = new Map<string, LatestReview & { readonly reviewId: number }>()
  for (const review of reviews) {
    const reviewer = review.user?.login
    const verdict = verdictOf(review.state)
    if (reviewer === undefined || verdict === undefined || review.dismissed === true) continue
    const earlier = latestByReviewer.get(reviewer)
    if (verdict === "commented" && earlier !== undefined && earlier.verdict !== "commented") {
      continue
    }
    latestByReviewer.set(reviewer, {
      reviewer,
      verdict,
      comments: review.body === undefined || review.body === "" ? [] : [review.body],
      reviewId: review.id ?? 0,
    })
  }
  return [...latestByReviewer.values()]
}

/** Gitea's merge options for a squash merge that deletes the branch. */
export const squashMergeOptions = (
  expectedHead: string,
  text: PullRequestText,
): Gitea.MergePullRequestOption => ({
  do: "squash",
  merge_title_field: text.title,
  merge_message_field: text.body,
  head_commit_id: expectedHead,
  delete_branch_after_merge: true,
})

/** A line comment of a review, with its file, for the agent's prompt. */
export const reviewCommentText = (comment: Gitea.PullReviewComment) =>
  comment.path === undefined ? (comment.body ?? "") : `${comment.path}: ${comment.body ?? ""}`

/**
 * `ForgeApi` for Gitea, on the generated client (`@agent-os/gitea-client`) over Effect's
 * `HttpClient`. Each call reads the saved connection (`ForgeConnectionStore.get`): the URL, and
 * the token for `Authorization: token <token>` (a redacted header name in Effect, so traces show
 * `<redacted>`). No connection: `ForgeNotConnected`.
 *
 * Slice 3: `getRepo` (`repoGet`; 404 is `None`), `createRepo` (`createCurrentUserRepo`, no
 * auto-init, so the first push sets the content), `gitAuth` (token user and token).
 * Slice 7: the PR calls of the `PullRequestSync`. The required checks come from the base branch's
 * effective protection (`repoGetBranch`), so a branch with no protection has none.
 */
export const GiteaForgeApiLive = Layer.effect(
  ForgeApi,
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient
    const store = yield* ForgeConnectionStore

    const saved = savedConnection(store)

    /** A Gitea client for the saved connection. */
    const client = Effect.gen(function* () {
      const s = yield* saved
      if (s.connection.provider !== "gitea") {
        return yield* new ForgeApiError({
          operation: "connect",
          reason: `${s.connection.provider} is not supported yet; Phase 1 connects Gitea only`,
          retryable: false,
        })
      }
      return giteaClient(http, s.connection.url, Option.some(s.token))
    })

    const call = <A, E>(operation: string, effect: Effect.Effect<A, E>) =>
      effect.pipe(
        Effect.timeout(FORGE_CALL_TIMEOUT),
        Effect.mapError((e) => toForgeApiError(operation, e)),
      )

    const isNotFound = (e: unknown) =>
      typeof e === "object" && e !== null && "_tag" in e && e._tag === "404"

    /** The value, or `None` when the forge answers 404. */
    const noneWhenNotFound = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.asSome,
        Effect.catchIf(isNotFound, () => Effect.succeedNone),
      )

    const findBranch = (gitea: Gitea.GiteaClient, repo: RepoRef, branch: string) =>
      call(
        "readPullRequestFacts",
        noneWhenNotFound(gitea.repoGetBranch(repo.owner, repo.name, branch, undefined)),
      )

    const readRequiredChecks = (
      gitea: Gitea.GiteaClient,
      repo: RepoRef,
      baseBranch: Gitea.Branch,
      headCommit: string,
    ) =>
      Effect.gen(function* () {
        const contextPatterns =
          baseBranch.enable_status_check === true ? (baseBranch.status_check_contexts ?? []) : []
        if (contextPatterns.length === 0) return []
        const combined = yield* call(
          "readPullRequestFacts",
          gitea.repoGetCombinedStatusByRef(repo.owner, repo.name, headCommit, undefined),
        )
        return requiredChecksOf(contextPatterns, combined.statuses ?? [])
      })

    const readLatestReviews = (gitea: Gitea.GiteaClient, repo: RepoRef, number: number) =>
      Effect.gen(function* () {
        const reviews = yield* call(
          "readPullRequestFacts",
          gitea.repoListPullReviews(repo.owner, repo.name, number, undefined),
        )
        return yield* Effect.forEach(latestReviewsOf(reviews), ({ reviewId, ...review }) =>
          review.verdict !== "changes-requested"
            ? Effect.succeed(review)
            : Effect.map(
                call(
                  "readPullRequestFacts",
                  gitea.repoGetPullReviewComments(
                    repo.owner,
                    repo.name,
                    number,
                    reviewId,
                    undefined,
                  ),
                ),
                (lineComments) => ({
                  ...review,
                  comments: [...review.comments, ...lineComments.map(reviewCommentText)],
                }),
              ),
        )
      })

    /** The end of the job's log, or `None` when the link does not name a job of this run. */
    const readLogOfJob = (gitea: Gitea.GiteaClient, repo: RepoRef, { runId, jobId }: LinkedJob) =>
      Effect.gen(function* () {
        const job = yield* call(
          "readLogsOfFailedChecks",
          gitea.getWorkflowJob(repo.owner, repo.name, jobId, undefined),
        )
        // An older Gitea has positions in the link, not ids: they can name a job of another run.
        if (String(job.run_id) !== runId) return Option.none<string>()
        const { connection, token } = yield* saved
        const log = yield* call(
          "readLogsOfFailedChecks",
          readEndOfJobLog(http, connection.url, token, {
            ...repo,
            jobId,
            maxBytes: MAX_OUTPUT_BYTES,
          }),
        )
        return Option.liftPredicate(lastLinesOfJobLog(log), (lastLines) => lastLines !== "")
      })

    /** A log that cannot be read is left out: the other logs still help. */
    const readLogsOfFailedChecks = (
      repo: RepoRef,
      { commit, checks }: { readonly commit: string; readonly checks: ReadonlyArray<string> },
    ) =>
      Effect.gen(function* () {
        const gitea = yield* client
        const combined = yield* call(
          "readLogsOfFailedChecks",
          gitea.repoGetCombinedStatusByRef(repo.owner, repo.name, commit, undefined),
        )
        const failedJobs = failedStatusesOf(checks, combined.statuses ?? []).flatMap((status) => {
          const job = jobOfTargetUrl(status.target_url ?? "")
          return job === undefined ? [] : [{ check: status.context ?? "", job }]
        })
        const logs = yield* Effect.forEach(
          failedJobs.slice(0, MAX_LOGS_OF_FAILED_CHECKS),
          ({ check, job }) =>
            readLogOfJob(gitea, repo, job).pipe(
              Effect.catch((error) =>
                Effect.as(
                  Effect.logWarning(`CI log of ${check} not read`, error),
                  Option.none<string>(),
                ),
              ),
              Effect.map(Option.map((lastLines): FailedCheckLog => ({ check, lastLines }))),
            ),
        )
        return logs.flatMap(Option.toArray)
      })

    const readPullRequest = (gitea: Gitea.GiteaClient, repo: RepoRef, number: number) =>
      call(
        "readPullRequestFacts",
        gitea.repoGetPullRequest(repo.owner, repo.name, number, undefined),
      )

    const readPullRequestFacts = (
      repo: RepoRef,
      pullRequest: { readonly number: number; readonly branch: string },
    ) =>
      Effect.gen(function* () {
        const gitea = yield* client
        const pr = yield* readPullRequest(gitea, repo, pullRequest.number)
        const pullRequestHead = pr.head?.sha
        const baseBranchName = pr.base?.ref
        if (pullRequestHead === undefined || baseBranchName === undefined) {
          return yield* missingField("readPullRequestFacts", "the PR head or base")
        }
        const branch = yield* findBranch(gitea, repo, pullRequest.branch)
        const state = pullRequestStateOf(pr)
        const facts: PullRequestFactsFromForge = {
          number: pullRequest.number,
          state,
          ...(pr.merge_commit_sha === undefined || state !== "merged"
            ? {}
            : { mergeCommit: pr.merge_commit_sha }),
          pullRequestHead,
          branchHead: Option.match(branch, {
            onNone: () => pullRequestHead,
            onSome: (found) => found.commit?.id ?? pullRequestHead,
          }),
          mergesWithoutConflict: pr.mergeable ?? false,
          behindBaseBranch: false,
          requiredChecks: [],
          latestReviews: [],
        }
        if (state !== "open") return facts
        const baseBranch = yield* findBranch(gitea, repo, baseBranchName)
        if (Option.isNone(baseBranch)) {
          return yield* missingField("readPullRequestFacts", `the base branch ${baseBranchName}`)
        }
        const baseHead = baseBranch.value.commit?.id
        return {
          ...facts,
          behindBaseBranch: baseHead !== undefined && pr.merge_base !== baseHead,
          requiredChecks: yield* readRequiredChecks(gitea, repo, baseBranch.value, pullRequestHead),
          latestReviews: yield* readLatestReviews(gitea, repo, pullRequest.number),
        }
      })

    return ForgeApi.of({
      provider: "gitea",

      getRepo: (repo) =>
        Effect.gen(function* () {
          const gitea = yield* client
          const found = yield* call(
            "getRepo",
            noneWhenNotFound(gitea.repoGet(repo.owner, repo.name, undefined)),
          )
          if (Option.isNone(found)) return Option.none()
          return Option.some(yield* toForgeRepo("getRepo", found.value))
        }),

      createRepo: ({ name, description, private: isPrivate, defaultBranch }) =>
        Effect.gen(function* () {
          const gitea = yield* client
          const made = yield* call(
            "createRepo",
            gitea.createCurrentUserRepo({
              payload: {
                name,
                description,
                private: isPrivate,
                default_branch: defaultBranch,
                auto_init: false,
              },
            }),
          )
          return yield* toForgeRepo("createRepo", made)
        }),

      gitAuth: Effect.map(saved, (s) => ({ username: s.connection.user, password: s.token })),

      findPullRequestByBranch: (repo, { base, branch }) =>
        Effect.gen(function* () {
          const gitea = yield* client
          const found = yield* call(
            "findPullRequestByBranch",
            noneWhenNotFound(
              gitea.repoGetPullRequestByBaseHead(repo.owner, repo.name, base, branch, undefined),
            ),
          )
          if (Option.isNone(found)) return Option.none()
          return Option.some(yield* toPullRequestLink("findPullRequestByBranch", found.value))
        }),

      openPullRequest: (repo, { base, branch, text }) =>
        Effect.gen(function* () {
          const gitea = yield* client
          const opened = yield* call(
            "openPullRequest",
            gitea.repoCreatePullRequest(repo.owner, repo.name, {
              payload: { base, head: branch, title: text.title, body: text.body },
            }),
          )
          return yield* toPullRequestLink("openPullRequest", opened)
        }),

      readPullRequestFacts,

      readLogsOfFailedChecks,

      squashMergePullRequest: (repo, { number, expectedHead, text }) =>
        Effect.gen(function* () {
          const gitea = yield* client
          yield* call(
            "squashMergePullRequest",
            gitea
              .repoMergePullRequest(repo.owner, repo.name, number, {
                payload: squashMergeOptions(expectedHead, text),
              })
              .pipe(
                Effect.retry({
                  while: isMergeNotAllowedNow,
                  schedule: MERGE_RETRY_SPACING,
                  times: MERGE_RETRIES_WHILE_GITEA_TESTS_FOR_CONFLICTS,
                }),
              ),
          )
        }),

      closePullRequest: (repo, { number, comment }) =>
        Effect.gen(function* () {
          const gitea = yield* client
          yield* call(
            "closePullRequest",
            gitea.repoEditPullRequest(repo.owner, repo.name, number, {
              payload: { state: "closed" },
            }),
          )
          yield* call(
            "closePullRequest",
            gitea.issueCreateComment(repo.owner, repo.name, number, { payload: { body: comment } }),
          )
        }),

      reopenPullRequest: (repo, number) =>
        Effect.gen(function* () {
          const gitea = yield* client
          yield* call(
            "reopenPullRequest",
            gitea.repoEditPullRequest(repo.owner, repo.name, number, {
              payload: { state: "open" },
            }),
          )
        }),

      rebasePullRequestBranchOnBase: (repo, number) =>
        Effect.gen(function* () {
          const gitea = yield* client
          yield* call(
            "rebasePullRequestBranchOnBase",
            gitea.repoUpdatePullRequest(repo.owner, repo.name, number, {
              params: { style: "rebase" },
            }),
          )
        }),
    })
  }),
)
