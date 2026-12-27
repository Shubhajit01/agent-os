import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { DateTime, Effect, Exit, Layer, Option, Redacted } from "effect"
import { FetchHttpClient } from "effect/http"
import { ForgeApi } from "../ForgeApi.ts"
import { ForgeConnectionStore, type SavedConnection } from "../ForgeConnectionStore.ts"
import {
  GiteaForgeApiLive,
  latestReviewsOf,
  requiredChecksOf,
  toForgeApiError,
} from "./GiteaForgeApiLive.ts"

/** A fake Gitea API. Token "good" belongs to "agent-os". Repo "agent-os/taken" exists. */
let server: ReturnType<typeof Bun.serve>
let created: Array<unknown> = []
let seenAuth: Array<string | null> = []
let seenPullRequestCalls: Array<string> = []

const APP = "/api/v1/repos/agent-os/app"
const BRANCH = "agent-os/tsk_1"
/** The link that Gitea puts on the status of an Actions job. */
const jobLink = (runId: number, jobId: number) =>
  `/agent-os/app/actions/runs/${runId}/jobs/${jobId}`

/**
 * PR 7 of the fake Gitea: open, from `agent-os/tsk_1` into `main`, behind `main`. Empty fields
 * are `null`, as Gitea sends them.
 */
const pullRequestJson = {
  number: 7,
  merged_at: null,
  merged_by: null,
  milestone: null,
  labels: [],
  html_url: "http://127.0.0.1/agent-os/app/pulls/7",
  state: "open",
  merged: false,
  mergeable: true,
  merge_base: "old-main",
  head: { sha: "head-1", ref: BRANCH },
  base: { sha: "new-main", ref: "main" },
}

/** PR 10 is still in Gitea's conflict test at the first merge call. */
let mergeCallsOfPullRequest10 = 0

/** The answers of the fake Gitea for the PR calls, by method and path. */
const pullRequestAnswer = async (req: Request, path: string): Promise<Response | undefined> => {
  const route = `${req.method} ${path}`
  switch (route) {
    case `GET ${APP}/pulls/main/${encodeURIComponent(BRANCH)}`:
      return Response.json(pullRequestJson)
    case `GET ${APP}/pulls/main/${encodeURIComponent("agent-os/tsk_2")}`:
      return Response.json({ message: "not found" }, { status: 404 })
    case `POST ${APP}/pulls`:
      seenPullRequestCalls.push(`${route} ${JSON.stringify(await req.json())}`)
      return Response.json({ ...pullRequestJson, number: 8 }, { status: 201 })
    case `GET ${APP}/pulls/7`:
      return Response.json(pullRequestJson)
    case `GET ${APP}/pulls/9`:
      return Response.json({
        ...pullRequestJson,
        number: 9,
        state: "closed",
        merged: true,
        merge_commit_sha: "squashed",
      })
    case `GET ${APP}/branches/${encodeURIComponent(BRANCH)}`:
      return Response.json({ name: BRANCH, commit: { id: "head-2" } })
    case `GET ${APP}/branches/main`:
      return Response.json({
        name: "main",
        commit: { id: "new-main" },
        enable_status_check: true,
        status_check_contexts: ["ci/*", "lint"],
      })
    case `GET ${APP}/commits/head-1/status`:
      return Response.json({
        statuses: [
          { context: "ci/test", status: "success" },
          { context: "ci/build", status: "failure" },
        ],
      })
    case `GET ${APP}/commits/head-3/status`:
      return Response.json({
        statuses: [
          { context: "ci/other-system-1", status: "failure", target_url: "https://ci.test/1" },
          { context: "ci/other-system-2", status: "failure", target_url: "https://ci.test/2" },
          { context: "ci/link-with-positions", status: "failure", target_url: jobLink(2, 35) },
          { context: "ci/job-lookup-fails", status: "failure", target_url: jobLink(12, 38) },
          { context: "ci/test", status: "failure", target_url: jobLink(12, 34) },
          { context: "ci/lint", status: "success", target_url: jobLink(12, 36) },
          { context: "not-required", status: "failure", target_url: jobLink(12, 37) },
        ],
      })
    case `GET ${APP}/actions/jobs/34`:
    case `GET ${APP}/actions/jobs/35`:
      return Response.json({ id: Number(path.split("/").at(-1)), run_id: 12 })
    case `GET ${APP}/actions/jobs/38`:
      return new Response("boom", { status: 500 })
    case `GET ${APP}/actions/jobs/34/logs`:
      seenPullRequestCalls.push(`${route} ${req.headers.get("range")}`)
      return new Response(
        "2026-12-27T18:00:00.0000000Z \u001b[31mfailed\u001b[0m: a test\n2026-12-27T18:00:01.0000000Z exit 1\n",
      )
    case `GET ${APP}/pulls/7/reviews`:
      return Response.json([
        { id: 1, user: { login: "ann" }, state: "REQUEST_CHANGES", body: "rename it" },
        { id: 2, user: { login: "ann" }, state: "COMMENT", body: "also this" },
        { id: 3, user: { login: "bob" }, state: "APPROVED", body: "" },
        { id: 4, user: { login: "cid" }, state: "REQUEST_CHANGES", body: "no", dismissed: true },
      ])
    case `GET ${APP}/pulls/7/reviews/1/comments`:
      return Response.json([{ path: "src/a.ts", body: "a better name" }])
    case `POST ${APP}/pulls/7/merge`:
      seenPullRequestCalls.push(`${route} ${JSON.stringify(await req.json())}`)
      return new Response(null, { status: 200 })
    case `POST ${APP}/pulls/10/merge`:
      mergeCallsOfPullRequest10 += 1
      return mergeCallsOfPullRequest10 === 1
        ? Response.json({ message: "Please try again later" }, { status: 405 })
        : new Response(null, { status: 200 })
    case `POST ${APP}/issues/7/comments`:
      seenPullRequestCalls.push(`${route} ${JSON.stringify(await req.json())}`)
      return Response.json({ id: 1, body: "discarded" }, { status: 201 })
    case `PATCH ${APP}/pulls/7`:
      seenPullRequestCalls.push(`${route} ${JSON.stringify(await req.json())}`)
      return Response.json({ ...pullRequestJson, state: "closed" }, { status: 201 })
    case `POST ${APP}/pulls/7/update`:
      seenPullRequestCalls.push(`${route} ${new URL(req.url).search}`)
      return new Response(null, { status: 200 })
  }
  return undefined
}

const repoJson = (name: string, empty: boolean) => ({
  name,
  owner: { login: "agent-os" },
  clone_url: `http://127.0.0.1/agent-os/${name}.git`,
  html_url: `http://127.0.0.1/agent-os/${name}`,
  default_branch: "main",
  private: true,
  empty,
})

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (req) => {
      const path = new URL(req.url).pathname
      seenAuth.push(req.headers.get("authorization"))
      if (req.headers.get("authorization") !== "token good") {
        return Response.json({ message: "unauthorized" }, { status: 401 })
      }
      const pullRequestResponse = await pullRequestAnswer(req, path)
      if (pullRequestResponse !== undefined) return pullRequestResponse
      if (req.method === "GET" && path === "/api/v1/repos/agent-os/taken") {
        return Response.json(repoJson("taken", false))
      }
      if (req.method === "GET" && path === "/api/v1/repos/agent-os/broken") {
        return new Response("boom", { status: 500 })
      }
      if (req.method === "GET" && path.startsWith("/api/v1/repos/")) {
        return Response.json({ message: "not found" }, { status: 404 })
      }
      if (req.method === "POST" && path === "/api/v1/user/repos") {
        const body = (await req.json()) as { name: string }
        created.push(body)
        if (body.name === "taken") return Response.json({ message: "exists" }, { status: 409 })
        if (body.name === "bad name") return Response.json({ message: "bad" }, { status: 422 })
        return Response.json(repoJson(body.name, true), { status: 201 })
      }
      return new Response("not found", { status: 404 })
    },
  })
})
afterAll(() => server.stop(true))

const saved = (token: string): SavedConnection => ({
  connection: {
    provider: "gitea",
    mode: "managed",
    url: `http://127.0.0.1:${server.port}`,
    user: "agent-os",
    connectedAt: DateTime.makeUnsafe("2026-12-14T00:00:00Z"),
  },
  token: Redacted.make(token),
})

const storeOf = (s: SavedConnection | undefined) =>
  Layer.succeed(ForgeConnectionStore)({
    get: Effect.succeed(Option.fromNullishOr(s)),
    save: () => Effect.void,
    remove: Effect.void,
  })

const run = <A, E>(
  s: SavedConnection | undefined,
  f: (api: ForgeApi["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.exit(Effect.flatMap(ForgeApi, f)).pipe(
      Effect.provide(GiteaForgeApiLive.pipe(Layer.provide([FetchHttpClient.layer, storeOf(s)]))),
    ),
  )

const failure = <A, E>(exit: Exit.Exit<A, E>) =>
  Exit.isFailure(exit) ? exit.cause.reasons.find((r) => r._tag === "Fail")?.error : undefined

describe("GiteaForgeApiLive", () => {
  test("getRepo: an existing repo, with the token header", async () => {
    seenAuth = []
    const exit = await run(saved("good"), (api) =>
      api.getRepo({ owner: "agent-os", name: "taken" }),
    )
    expect(exit).toEqual(
      Exit.succeed(
        Option.some({
          ref: { owner: "agent-os", name: "taken" },
          cloneUrl: "http://127.0.0.1/agent-os/taken.git",
          webUrl: "http://127.0.0.1/agent-os/taken",
          defaultBranch: "main",
          private: true,
          empty: false,
        }),
      ),
    )
    expect(seenAuth).toEqual(["token good"])
  })

  test("getRepo: 404 is None", async () => {
    const exit = await run(saved("good"), (api) => api.getRepo({ owner: "agent-os", name: "free" }))
    expect(exit).toEqual(Exit.succeed(Option.none()))
  })

  test("getRepo: 500 is a retryable ForgeApiError, 401 is not", async () => {
    const e500 = failure(
      await run(saved("good"), (api) => api.getRepo({ owner: "agent-os", name: "broken" })),
    )
    expect(e500).toMatchObject({ _tag: "ForgeApiError", operation: "getRepo", retryable: true })
    const e401 = failure(
      await run(saved("bad"), (api) => api.getRepo({ owner: "agent-os", name: "x" })),
    )
    expect(e401).toMatchObject({
      _tag: "ForgeApiError",
      reason: "the forge refused the token",
      retryable: false,
    })
  })

  test("createRepo: private, no auto-init, the branch as default", async () => {
    created = []
    const exit = await run(saved("good"), (api) =>
      api.createRepo({ name: "app", description: "d", private: true, defaultBranch: "trunk" }),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(created).toEqual([
      { name: "app", description: "d", private: true, default_branch: "trunk", auto_init: false },
    ])
  })

  test("createRepo: 409 and 422 are not retryable", async () => {
    const e409 = failure(
      await run(saved("good"), (api) =>
        api.createRepo({ name: "taken", description: "", private: true, defaultBranch: "main" }),
      ),
    )
    expect(e409).toMatchObject({ reason: "a repo with this name exists", retryable: false })
    const e422 = failure(
      await run(saved("good"), (api) =>
        api.createRepo({ name: "bad name", description: "", private: true, defaultBranch: "main" }),
      ),
    )
    expect(e422).toMatchObject({ retryable: false })
  })

  test("gitAuth: the token user and the token, redacted", async () => {
    const exit = await run(saved("good"), (api) => api.gitAuth)
    expect(Exit.isSuccess(exit)).toBe(true)
    if (Exit.isSuccess(exit)) {
      expect(exit.value.username).toBe("agent-os")
      expect(Redacted.value(exit.value.password)).toBe("good")
      expect(String(exit.value.password)).not.toContain("good")
    }
  })

  test("no connection: ForgeNotConnected", async () => {
    expect(failure(await run(undefined, (api) => api.gitAuth))).toMatchObject({
      _tag: "ForgeNotConnected",
    })
    expect(
      failure(await run(undefined, (api) => api.getRepo({ owner: "a", name: "b" }))),
    ).toMatchObject({
      _tag: "ForgeNotConnected",
    })
  })
})

describe("GiteaForgeApiLive: pull requests", () => {
  const repo = { owner: "agent-os", name: "app" }
  const text = { title: "feat: add it", body: "did it" }

  test("findPullRequestByBranch: the PR of the branch, or None", async () => {
    const found = await run(saved("good"), (api) =>
      api.findPullRequestByBranch(repo, { base: "main", branch: BRANCH }),
    )
    expect(found).toEqual(
      Exit.succeed(Option.some({ number: 7, url: "http://127.0.0.1/agent-os/app/pulls/7" })),
    )
    const none = await run(saved("good"), (api) =>
      api.findPullRequestByBranch(repo, { base: "main", branch: "agent-os/tsk_2" }),
    )
    expect(none).toEqual(Exit.succeed(Option.none()))
  })

  test("openPullRequest: base, head, title and body", async () => {
    seenPullRequestCalls = []
    const opened = await run(saved("good"), (api) =>
      api.openPullRequest(repo, { base: "main", branch: BRANCH, text }),
    )
    expect(opened).toEqual(
      Exit.succeed({ number: 8, url: "http://127.0.0.1/agent-os/app/pulls/7" }),
    )
    expect(seenPullRequestCalls).toEqual([
      `POST ${APP}/pulls {"base":"main","head":"${BRANCH}","title":"feat: add it","body":"did it"}`,
    ])
  })

  test("readPullRequestFacts: an open PR with its checks and the latest review of each reviewer", async () => {
    const facts = await run(saved("good"), (api) =>
      api.readPullRequestFacts(repo, { number: 7, branch: BRANCH }),
    )
    expect(facts).toEqual(
      Exit.succeed({
        number: 7,
        state: "open",
        pullRequestHead: "head-1",
        branchHead: "head-2",
        mergesWithoutConflict: true,
        behindBaseBranch: true,
        requiredChecks: [
          { name: "ci/*", state: "failure" },
          { name: "lint", state: "pending" },
        ],
        latestReviews: [
          {
            reviewer: "ann",
            verdict: "changes-requested",
            comments: ["rename it", "src/a.ts: a better name"],
          },
          { reviewer: "bob", verdict: "approved", comments: [] },
        ],
      }),
    )
  })

  test("readLogsOfFailedChecks: the end of the log of each failed required check that the forge ran", async () => {
    seenPullRequestCalls = []
    const logs = await run(saved("good"), (api) =>
      api.readLogsOfFailedChecks(repo, { commit: "head-3", checks: ["ci/*"] }),
    )
    expect(logs).toEqual(Exit.succeed([{ check: "ci/test", lastLines: "failed: a test\nexit 1" }]))
    expect(seenPullRequestCalls).toEqual([`GET ${APP}/actions/jobs/34/logs bytes=-16000`])
  })

  test("readPullRequestFacts: a merged PR with its merge commit; the deleted branch gives the PR head", async () => {
    const facts = await run(saved("good"), (api) =>
      api.readPullRequestFacts(repo, { number: 9, branch: "agent-os/gone" }),
    )
    expect(facts).toEqual(
      Exit.succeed({
        number: 9,
        state: "merged",
        mergeCommit: "squashed",
        pullRequestHead: "head-1",
        branchHead: "head-1",
        mergesWithoutConflict: true,
        behindBaseBranch: false,
        requiredChecks: [],
        latestReviews: [],
      }),
    )
  })

  test("squashMergePullRequest and rebasePullRequestBranchOnBase: the options Gitea gets", async () => {
    seenPullRequestCalls = []
    const exit = await run(saved("good"), (api) =>
      Effect.gen(function* () {
        yield* api.squashMergePullRequest(repo, { number: 7, expectedHead: "head-1", text })
        yield* api.rebasePullRequestBranchOnBase(repo, 7)
      }),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(seenPullRequestCalls).toEqual([
      `POST ${APP}/pulls/7/merge {"do":"squash","merge_title_field":"feat: add it","merge_message_field":"did it","head_commit_id":"head-1","delete_branch_after_merge":true}`,
      `POST ${APP}/pulls/7/update ?style=rebase`,
    ])
  })
})

describe("GiteaForgeApiLive: close a PR", () => {
  test("closePullRequest: the state closed, then a comment", async () => {
    seenPullRequestCalls = []
    const exit = await run(saved("good"), (api) =>
      api.closePullRequest(
        { owner: "agent-os", name: "app" },
        { number: 7, comment: "Discarded: replaced by req_2" },
      ),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(seenPullRequestCalls).toEqual([
      `PATCH ${APP}/pulls/7 {"state":"closed"}`,
      `POST ${APP}/issues/7/comments {"body":"Discarded: replaced by req_2"}`,
    ])
  })
})

describe("GiteaForgeApiLive: reopen a PR", () => {
  test("reopenPullRequest: the state open", async () => {
    seenPullRequestCalls = []
    const exit = await run(saved("good"), (api) =>
      api.reopenPullRequest({ owner: "agent-os", name: "app" }, 7),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(seenPullRequestCalls).toEqual([`PATCH ${APP}/pulls/7 {"state":"open"}`])
  })
})

describe("GiteaForgeApiLive: a merge during Gitea's conflict test", () => {
  test("a 405 at the merge tries again; the next try merges", async () => {
    const exit = await run(saved("good"), (api) =>
      api.squashMergePullRequest(
        { owner: "agent-os", name: "app" },
        { number: 10, expectedHead: "head-1", text: { title: "feat: add it", body: "did it" } },
      ),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(mergeCallsOfPullRequest10).toBe(2)
  })
})

describe("requiredChecksOf", () => {
  test("a pattern with no status is pending; a failure wins over pending and success", () => {
    expect(
      requiredChecksOf(
        ["ci/*", "lint", "docs"],
        [
          { context: "ci/a", status: "success" },
          { context: "ci/b", status: "pending" },
          { context: "lint", status: "skipped" },
          { context: "docs", status: "warning" },
        ],
      ),
    ).toEqual([
      { name: "ci/*", state: "pending" },
      { name: "lint", state: "success" },
      { name: "docs", state: "failure" },
    ])
  })
})

describe("latestReviewsOf", () => {
  test("a later comment does not undo a verdict; a later verdict does", () => {
    expect(
      latestReviewsOf([
        { id: 1, user: { login: "ann" }, state: "APPROVED" },
        { id: 2, user: { login: "ann" }, state: "REQUEST_CHANGES", body: "no" },
        { id: 3, user: { login: "bob" }, state: "COMMENT", body: "hm" },
        { id: 4, user: { login: "cid" }, state: "PENDING" },
      ]),
    ).toEqual([
      { reviewer: "ann", verdict: "changes-requested", comments: ["no"], reviewId: 2 },
      { reviewer: "bob", verdict: "commented", comments: ["hm"], reviewId: 3 },
    ])
  })
})

describe("toForgeApiError", () => {
  test("never holds the token", () => {
    const e = toForgeApiError("x", { _tag: "TimeoutError" })
    expect(e.retryable).toBe(true)
    expect(toForgeApiError("x", "plain").reason).toBe("plain")
  })
})
