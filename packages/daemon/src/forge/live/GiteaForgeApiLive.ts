import { Gitea } from "@agent-os/gitea-client"
import { Duration, Effect, Layer, Option, Redacted } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { ForgeNotConnected } from "../Errors.ts"
import { ForgeApi, ForgeApiError, type ForgeRepo } from "../ForgeApi.ts"
import { ForgeConnectionStore } from "../ForgeConnectionStore.ts"

/** Time limit for one HTTP call to the forge. */
export const FORGE_CALL_TIMEOUT = Duration.seconds(15)

/**
 * A failed call in our words. Never holds a header, so never the token.
 * `retryable`: no answer, a time-out or a 5xx. A 4xx is not retryable.
 */
export const toForgeApiError = (operation: string, e: unknown): ForgeApiError => {
  const fail = (reason: string, retryable: boolean) =>
    new ForgeApiError({ operation, reason, retryable })
  if (typeof e !== "object" || e === null || !("_tag" in e)) return fail(String(e), true)
  const tag = String(e._tag)
  if (tag === "TimeoutError")
    return fail(`no answer in ${Duration.format(FORGE_CALL_TIMEOUT)}`, true)
  if (tag === "SchemaError") return fail("the answer is not what Gitea sends", false)
  // Generated client errors for a documented status: `_tag` is the status, such as "409".
  if (/^\d{3}$/.test(tag)) {
    const status = Number(tag)
    return fail(
      status === 409
        ? "a repo with this name exists"
        : status === 422
          ? "the forge refused the input (for example a name it does not allow)"
          : status === 401 || status === 403
            ? "the forge refused the token"
            : `HTTP ${status}`,
      status >= 500,
    )
  }
  if ("reason" in e && typeof e.reason === "object" && e.reason !== null && "_tag" in e.reason) {
    const reason = e.reason as { _tag: string; response?: { status: number } }
    if (reason._tag === "StatusCodeError" && reason.response !== undefined) {
      const status = reason.response.status
      return fail(
        status === 401 || status === 403 ? "the forge refused the token" : `HTTP ${status}`,
        status >= 500,
      )
    }
    return fail(`cannot reach the forge (${reason._tag})`, true)
  }
  return fail(tag, true)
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

const later = (operation: string) =>
  Effect.fail(
    new ForgeApiError({ operation, reason: "not available before slice 6", retryable: false }),
  )

/**
 * `ForgeApi` for Gitea, on the generated client (`@agent-os/gitea-client`) over Effect's
 * `HttpClient`. Each call reads the saved connection (`ForgeConnectionStore.get`): the URL, and
 * the token for `Authorization: token <token>` (a redacted header name in Effect, so traces show
 * `<redacted>`). No connection: `ForgeNotConnected`.
 *
 * Slice 3: `getRepo` (`repoGet`; 404 is `None`), `createRepo` (`createCurrentUserRepo`, no
 * auto-init, so the first push sets the content), `gitAuth` (token user and token).
 * Issues and PRs come in slice 6; until then they fail with `ForgeApiError`.
 */
export const GiteaForgeApiLive = Layer.effect(
  ForgeApi,
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient
    const store = yield* ForgeConnectionStore

    const saved = Effect.flatMap(store.get, (s) =>
      Option.match(s, {
        onNone: () => Effect.fail(new ForgeNotConnected()),
        onSome: Effect.succeed,
      }),
    )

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
      return Gitea.make(
        http.pipe(
          HttpClient.mapRequest((request) =>
            HttpClientRequest.setHeader(
              HttpClientRequest.prependUrl(request, `${s.connection.url}/api/v1`),
              "authorization",
              `token ${Redacted.value(s.token)}`,
            ),
          ),
        ),
      )
    })

    const call = <A, E>(operation: string, effect: Effect.Effect<A, E>) =>
      effect.pipe(
        Effect.timeout(FORGE_CALL_TIMEOUT),
        Effect.mapError((e) => toForgeApiError(operation, e)),
      )

    return ForgeApi.of({
      provider: "gitea",

      getRepo: (repo) =>
        Effect.gen(function* () {
          const gitea = yield* client
          const found = yield* call(
            "getRepo",
            gitea.repoGet(repo.owner, repo.name, undefined).pipe(
              Effect.map(Option.some),
              Effect.catchIf(
                (e) => typeof e === "object" && e !== null && "_tag" in e && e._tag === "404",
                () => Effect.succeed(Option.none()),
              ),
            ),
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

      createIssue: () => later("createIssue"),
      openPullRequest: () => later("openPullRequest"),
      comment: () => later("comment"),
      findPullRequestByBranch: () => later("findPullRequestByBranch"),
      getPullRequest: () => later("getPullRequest"),
    })
  }),
)
