import { Gitea } from "@agent-os/gitea-client"
import { Effect, Option, Redacted } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import type { RepoRef } from "../ForgeApi.ts"

/** The JSON value with each `null` field left out; array items stay. */
export const withoutNullFields = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutNullFields)
  if (value === null || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, field]) => field !== null)
      .map(([key, field]) => [key, withoutNullFields(field)]),
  )
}

/**
 * Gitea sends `null` for an empty optional field (such as `merged_at` of an open PR), but its
 * spec, and so the generated client, expects the field to be left out.
 */
const leaveOutNullFields = (response: HttpClientResponse.HttpClientResponse) => {
  const isJson = response.headers["content-type"]?.includes("application/json") === true
  if (!isJson) return Effect.succeed(response)
  return Effect.map(response.json, (body) =>
    HttpClientResponse.fromWeb(
      response.request,
      new Response(JSON.stringify(withoutNullFields(body)), {
        status: response.status,
        headers: response.headers,
      }),
    ),
  )
}

/**
 * An HTTP client for the API of one forge URL. With a token, each call sends
 * `Authorization: token <token>`. `Authorization` is in Effect's redacted header names (the
 * default), so traces and logs show `<redacted>`.
 */
const giteaHttpClient = (
  http: HttpClient.HttpClient,
  url: string,
  token: Option.Option<Redacted.Redacted<string>>,
) =>
  HttpClient.mapRequest(http, (request) => {
    const based = HttpClientRequest.prependUrl(request, `${url}/api/v1`)
    return Option.isSome(token)
      ? HttpClientRequest.setHeader(based, "authorization", `token ${Redacted.value(token.value)}`)
      : based
  })

/** A Gitea client (the generated `@agent-os/gitea-client`) on `giteaHttpClient`. */
export const giteaClient = (
  http: HttpClient.HttpClient,
  url: string,
  token: Option.Option<Redacted.Redacted<string>>,
) =>
  Gitea.make(
    giteaHttpClient(http, url, token).pipe(
      HttpClient.transformResponse(Effect.flatMap(leaveOutNullFields)),
    ),
  )

/**
 * The last `maxBytes` of a CI job's log. The generated client drops the text of this call, because
 * the spec gives it no type. `Range` keeps a log of many megabytes on the forge.
 */
export const readEndOfJobLog = (
  http: HttpClient.HttpClient,
  url: string,
  token: Redacted.Redacted<string>,
  { owner, name, jobId, maxBytes }: RepoRef & { readonly jobId: string; readonly maxBytes: number },
) =>
  giteaHttpClient(http, url, Option.some(token))
    .get(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/actions/jobs/${jobId}/logs`,
      { headers: { range: `bytes=-${maxBytes}` } },
    )
    .pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.text),
      Effect.map((text) => text.slice(-maxBytes)),
    )

/**
 * What went wrong with one Gitea call, before each service puts it in its own words.
 * Never holds a header, so never the token.
 */
export type GiteaFailure =
  /** The call's time limit ended. */
  | { readonly _tag: "Timeout" }
  /** The answer is not what Gitea sends (`SchemaError`). */
  | { readonly _tag: "BadAnswer" }
  /**
   * An HTTP status that is not success. `documented`: the generated client names this status
   * for the operation (its error `_tag` is the status, such as "409").
   */
  | { readonly _tag: "Status"; readonly status: number; readonly documented: boolean }
  /** No HTTP answer (`HttpClientError` with another reason); `text` is that reason's tag. */
  | { readonly _tag: "NoAnswer"; readonly text: string }
  /** Anything else: its tag, or the value as text. */
  | { readonly _tag: "Other"; readonly text: string }

export const giteaFailure = (e: unknown): GiteaFailure => {
  if (typeof e !== "object" || e === null || !("_tag" in e)) {
    return { _tag: "Other", text: String(e) }
  }
  const tag = String(e._tag)
  if (tag === "TimeoutError") return { _tag: "Timeout" }
  if (tag === "SchemaError") return { _tag: "BadAnswer" }
  if (/^\d{3}$/.test(tag)) return { _tag: "Status", status: Number(tag), documented: true }
  if ("reason" in e && typeof e.reason === "object" && e.reason !== null && "_tag" in e.reason) {
    const reason = e.reason as { _tag: string; response?: { status: number } }
    if (reason._tag === "StatusCodeError" && reason.response !== undefined) {
      return { _tag: "Status", status: reason.response.status, documented: false }
    }
    return { _tag: "NoAnswer", text: reason._tag }
  }
  return { _tag: "Other", text: tag }
}
