import type { ForgeHealth } from "@agent-os/domain"
import { Gitea } from "@agent-os/gitea-client"
import { DateTime, Duration, Effect, Layer, Option, Redacted } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"

/** Time limit for one HTTP call. */
export const HEALTH_CALL_TIMEOUT = Duration.seconds(5)

/** What went wrong with one call, in our words. Never holds a header, so never the token. */
type CallProblem =
  | { readonly _tag: "Status"; readonly status: number }
  | { readonly _tag: "Other"; readonly text: string }

const toProblem = (e: unknown): CallProblem => {
  if (typeof e === "object" && e !== null && "_tag" in e) {
    if (e._tag === "TimeoutError") {
      return { _tag: "Other", text: `no answer in ${Duration.format(HEALTH_CALL_TIMEOUT)}` }
    }
    if (e._tag === "SchemaError")
      return { _tag: "Other", text: "the answer is not what Gitea sends" }
    if ("reason" in e && typeof e.reason === "object" && e.reason !== null && "_tag" in e.reason) {
      const reason = e.reason as { _tag: string; response?: { status: number } }
      if (reason._tag === "StatusCodeError" && reason.response !== undefined) {
        return { _tag: "Status", status: reason.response.status }
      }
      return { _tag: "Other", text: reason._tag }
    }
    return { _tag: "Other", text: String(e._tag) }
  }
  return { _tag: "Other", text: String(e) }
}

/**
 * `ForgeHealthCheck` for Gitea, on the generated Gitea client (`@agent-os/gitea-client`) over
 * Effect's `HttpClient` (give it `FetchHttpClient.layer` or `BunHttpClient`).
 * Two calls, each with a 5 s limit:
 * 1. `getVersion` (`GET /api/v1/version`), no token: reachable, and the server version.
 * 2. `userGetCurrent` (`GET /api/v1/user`) with `Authorization: token <token>`: the token works,
 *    and whose it is. 401 or 403 means the forge refused the token.
 * `Authorization` is in Effect's redacted header names (the default), so traces and logs show
 * `<redacted>`. Problems are our own words and never include the token.
 */
export const ForgeHealthCheckLive = Layer.effect(
  ForgeHealthCheck,
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient

    /** A Gitea client for one base URL, with the token header when there is one. */
    const client = (url: string, token: Option.Option<Redacted.Redacted<string>>) =>
      Gitea.make(
        http.pipe(
          HttpClient.mapRequest((request) => {
            const based = HttpClientRequest.prependUrl(request, `${url}/api/v1`)
            return Option.isSome(token)
              ? HttpClientRequest.setHeader(
                  based,
                  "authorization",
                  `token ${Redacted.value(token.value)}`,
                )
              : based
          }),
        ),
      )

    const call = <A, E>(effect: Effect.Effect<A, E>) =>
      effect.pipe(Effect.timeout(HEALTH_CALL_TIMEOUT), Effect.mapError(toProblem), Effect.result)

    return ForgeHealthCheck.of({
      check: ({ provider, url, token }) =>
        Effect.gen(function* () {
          const checkedAt = yield* DateTime.now
          const result = (health: Omit<ForgeHealth, "checkedAt">): ForgeHealth => ({
            ...health,
            checkedAt,
          })
          if (provider !== "gitea") {
            return result({
              reachable: false,
              authenticated: false,
              problem: `${provider} is not supported yet; Phase 1 connects Gitea only`,
            })
          }

          const version = yield* call(client(url, Option.none()).getVersion(undefined))
          if (version._tag === "Failure") {
            const p = version.failure
            return result({
              reachable: false,
              authenticated: false,
              problem:
                p._tag === "Status"
                  ? `${url} answered HTTP ${p.status}; is it a Gitea server?`
                  : `cannot reach ${url}: ${p.text}`,
            })
          }
          const serverVersion = version.success.version
          const base = {
            reachable: true,
            ...(serverVersion === undefined ? {} : { serverVersion }),
          }
          if (Option.isNone(token)) return result({ ...base, authenticated: false })

          const user = yield* call(client(url, token).userGetCurrent(undefined))
          if (user._tag === "Failure") {
            const p = user.failure
            return result({
              ...base,
              authenticated: false,
              problem:
                p._tag === "Status"
                  ? p.status === 401 || p.status === 403
                    ? "the forge refused the token"
                    : `the token check answered HTTP ${p.status}`
                  : `the token check failed: ${p.text}`,
            })
          }
          const login = user.success.login
          if (login === undefined) {
            return result({ ...base, authenticated: false, problem: "Gitea did not name the user" })
          }
          return result({ ...base, authenticated: true, user: login })
        }),
    })
  }),
)
