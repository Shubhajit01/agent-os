import type { ForgeHealth } from "@agent-os/domain"
import { DateTime, Duration, Effect, Layer, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { ForgeHealthCheck } from "./ForgeHealthCheck.ts"

/** Time limit for one HTTP call. */
export const HEALTH_CALL_TIMEOUT = Duration.seconds(5)

const GiteaVersion = Schema.Struct({ version: Schema.String })
const GiteaUser = Schema.Struct({ login: Schema.String })

/** Short words for an HTTP failure. Never holds a header, so never the token. */
const describe = (e: unknown): string => {
  if (typeof e === "object" && e !== null && "_tag" in e) {
    if (e._tag === "TimeoutError") return `no answer in ${Duration.format(HEALTH_CALL_TIMEOUT)}`
    if ("reason" in e && typeof e.reason === "object" && e.reason !== null && "_tag" in e.reason) {
      return String(e.reason._tag)
    }
    return String(e._tag)
  }
  return String(e)
}

/**
 * `ForgeHealthCheck` for Gitea, on Effect's `HttpClient` (give it `FetchHttpClient.layer` or
 * `BunHttpClient`). Two calls, each with a 5 s limit:
 * 1. `GET <url>/api/v1/version`, no token: reachable, and the server version.
 * 2. `GET <url>/api/v1/user` with `Authorization: token <token>`: the token works, and whose
 *    it is. 401 or 403 means the forge refused the token.
 * `Authorization` is in Effect's redacted header names (the default), so traces and logs show
 * `<redacted>`. Problems never include the token.
 */
export const ForgeHealthCheckLive = Layer.effect(
  ForgeHealthCheck,
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient

    const getJson = <S extends Schema.Top>(
      schema: S,
      request: HttpClientRequest.HttpClientRequest,
    ) =>
      http.execute(request).pipe(
        Effect.flatMap((response) =>
          response.status >= 200 && response.status < 300
            ? HttpClientResponse.schemaBodyJson(schema)(response).pipe(
                Effect.map((body) => ({ status: response.status, body: Option.some(body) })),
              )
            : Effect.succeed({ status: response.status, body: Option.none<S["Type"]>() }),
        ),
        Effect.timeout(HEALTH_CALL_TIMEOUT),
        Effect.mapError(describe),
      )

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

          const version = yield* getJson(
            GiteaVersion,
            HttpClientRequest.get(`${url}/api/v1/version`),
          ).pipe(Effect.result)
          if (version._tag === "Failure") {
            return result({
              reachable: false,
              authenticated: false,
              problem: `cannot reach ${url}: ${version.failure}`,
            })
          }
          if (Option.isNone(version.success.body)) {
            return result({
              reachable: false,
              authenticated: false,
              problem: `${url} answered HTTP ${version.success.status}; is it a Gitea server?`,
            })
          }
          const serverVersion = version.success.body.value.version
          if (Option.isNone(token))
            return result({ reachable: true, authenticated: false, serverVersion })

          const user = yield* getJson(
            GiteaUser,
            HttpClientRequest.get(`${url}/api/v1/user`).pipe(
              HttpClientRequest.setHeader("authorization", `token ${Redacted.value(token.value)}`),
            ),
          ).pipe(Effect.result)
          if (user._tag === "Failure") {
            return result({
              reachable: true,
              authenticated: false,
              serverVersion,
              problem: `the token check failed: ${user.failure}`,
            })
          }
          if (Option.isNone(user.success.body)) {
            const { status } = user.success
            return result({
              reachable: true,
              authenticated: false,
              serverVersion,
              problem:
                status === 401 || status === 403
                  ? "the forge refused the token"
                  : `the token check answered HTTP ${status}`,
            })
          }
          return result({
            reachable: true,
            authenticated: true,
            serverVersion,
            user: user.success.body.value.login,
          })
        }),
    })
  }),
)
